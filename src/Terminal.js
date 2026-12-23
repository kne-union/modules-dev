import React, {useEffect, useMemo, useRef, useState} from 'react';
import {createWithRemoteLoader} from '@kne/remote-loader';
import {buildDevMcpUrl, getDevMcpClients} from './mcpInstall';
import style from './terminal.module.scss';

const LOGS_URL = '/modules-dev-logs';
const COMPILE_WINDOW_MS = 1000;

const MARKS = {
    success: '✔',
    warning: '⚠',
    error: '✖',
    compiling: '●'
};

const readProjectName = logs => {
    for (const item of logs) {
        const matched = String(item.message || '').match(/^>\s+([^@\s]+)@/);
        if (matched) {
            return matched[1];
        }
    }
    return (typeof document !== 'undefined' && document.title) || 'dev';
};

const latestCompileLogs = logs => {
    const compiler = logs.filter(item => item.source === 'compiler');
    if (!compiler.length) {
        return [];
    }
    const latest = Math.max(...compiler.map(item => Date.parse(item.time) || 0));
    return compiler.filter(item => (Date.parse(item.time) || 0) >= latest - COMPILE_WINDOW_MS);
};

const commandNames = (logs, commands) => {
    if (Array.isArray(commands) && commands.length) {
        const visible = commands.filter(item => item && item.name && !item.hidden);
        const main = visible.find(item => item.main) || visible[0];
        return (main ? [main] : []).concat(visible.filter(item => item !== main)).map(item => item.name);
    }
    const names = [];
    logs.forEach(item => {
        if (item.source === 'backend' && item.command && !names.includes(item.command)) {
            names.push(item.command);
        }
    });
    return names;
};

const splitLogStack = message => {
    const text = String(message || '');
    const lines = text.split('\n');
    if (lines.length < 2) {
        return {summary: text, stack: []};
    }
    const stack = lines.slice(1);
    const hasFrame = stack.some(line => /^\s*at\s+/.test(line) || /@\S+:\d+/.test(line));
    if (!hasFrame) {
        return {summary: text, stack: []};
    }
    return {summary: lines[0], stack};
};

const diagnosticLines = (items, tone) => {
    const lines = [];
    items.forEach(item => {
        const parts = String(item.message || '').split('\n');
        parts.forEach((text, index) => {
            lines.push({
                text,
                tone: index === 0 && parts.length > 1 ? 'file' : tone
            });
        });
    });
    return lines;
};

const commandPanel = (logs, name) => {
    const lines = logs.filter(item => item.source === 'backend' && item.command === name);
    return {
        key: `command:${name}`,
        title: name,
        kind: 'success',
        meta: String(lines.length),
        follow: true,
        lines: lines.length ? lines.map(item => ({
            text: item.message,
            tone: 'log'
        })) : [{text: 'Waiting for output', tone: 'muted'}]
    };
};

const buildPanels = (logs, commands) => {
    const names = commandNames(logs, commands);
    const compileLogs = latestCompileLogs(logs);
    const errors = compileLogs.filter(item => item.level === 'error');
    const warnings = compileLogs.filter(item => item.level === 'warn');
    const panels = [];
    const [mainName, ...otherNames] = names;

    if (mainName) {
        panels.push(commandPanel(logs, mainName));
    }

    if (errors.length) {
        panels.push({
            key: 'error',
            title: 'Errors',
            kind: 'error',
            meta: String(errors.length),
            follow: false,
            lines: diagnosticLines(errors, 'error')
        });
    }
    if (warnings.length) {
        panels.push({
            key: 'warning',
            title: 'Warnings',
            kind: 'warning',
            meta: String(warnings.length),
            follow: false,
            lines: diagnosticLines(warnings, 'warning')
        });
    }

    otherNames.forEach(name => {
        panels.push(commandPanel(logs, name));
    });

    const frontend = logs.filter(item => item.source === 'frontend');
    if (frontend.length) {
        panels.push({
            key: 'frontend',
            title: 'Frontend',
            kind: frontend.some(item => item.level === 'error') ? 'error' : frontend.some(item => item.level === 'warn') ? 'warning' : 'compiling',
            meta: String(frontend.length),
            follow: true,
            lines: frontend.map((item, index) => {
                const split = splitLogStack(item.message);
                return {
                    id: `${item.time}-${index}`,
                    text: split.summary,
                    stack: split.stack,
                    tone: item.level === 'error' ? 'error' : item.level === 'warn' ? 'warning' : 'log'
                };
            })
        });
    }

    if (!panels.length) {
        panels.push({
            key: 'empty',
            title: 'server',
            kind: 'compiling',
            meta: '',
            follow: true,
            lines: [{text: 'Waiting for output', tone: 'muted'}]
        });
    }

    return panels;
};

const compileStatus = logs => {
    const compileLogs = latestCompileLogs(logs);
    if (!compileLogs.length) {
        return {kind: 'compiling', title: 'Compiling'};
    }
    if (compileLogs.some(item => item.level === 'error')) {
        return {kind: 'error', title: 'Failed to compile'};
    }
    if (compileLogs.some(item => item.level === 'warn')) {
        return {kind: 'warning', title: 'Compiled with warnings'};
    }
    return {kind: 'success', title: 'Compiled successfully'};
};

const copyText = async text => {
    if (navigator.clipboard && navigator.clipboard.writeText) {
        await navigator.clipboard.writeText(text);
        return;
    }
    const node = document.createElement('textarea');
    node.value = text;
    document.body.appendChild(node);
    node.select();
    document.execCommand('copy');
    document.body.removeChild(node);
};

const MCP_PROMPT = '用 get_logs 查询最近的开发日志；重复日志加上 dedupe: true。再用 watch_logs 看之后新产生的日志。';

const McpInstallGuide = ({mcpUrl}) => {
    const [copied, setCopied] = useState('');
    const [clientKey, setClientKey] = useState('cursor');
    const clients = getDevMcpClients(mcpUrl);
    const current = clients.find(item => item.key === clientKey) || clients[0];

    const copy = (key, text) => {
        copyText(text).then(() => {
            setCopied(key);
        }).catch(() => {
            setCopied('');
        });
    };

    return <div className={style.mcpGuide}>
        <p className={style.mcpGuideText}>在 AI 客户端（Cursor、WorkBuddy、Claude、VS Code、Codex 等）中安装 MCP，即可查询开发日志。开发服务已在当前地址提供该 MCP，无需令牌，地址必须使用当前页的绝对 URL。</p>
        <div className={style.mcpGuideRow}>
            <span>地址</span>
            <code>{mcpUrl}</code>
            <button type="button" onClick={() => copy('url', mcpUrl)}>{copied === 'url' ? '已复制' : '复制'}</button>
        </div>
        <h4 className={style.mcpGuideTitle}>选择 AI 客户端，写入配置</h4>
        <div className={style.mcpClients} role="radiogroup" aria-label="选择 AI 客户端">
            {clients.map(item => <button
                key={item.key}
                type="button"
                role="radio"
                aria-checked={item.key === current.key}
                className={`${style.mcpClient} ${item.key === current.key ? style.mcpClientActive : ''}`}
                onClick={() => setClientKey(item.key)}
            >{item.label}</button>)}
        </div>
        <div className={style.mcpCodeHead}>
            <div className={style.mcpCodePath}>
                {current.type === 'command' ? <strong>在终端中执行</strong> : <><strong>写入配置文件：</strong>{current.path}</>}
            </div>
            <button type="button" onClick={() => copy('config', current.content)}>{copied === 'config' ? '已复制' : '复制'}</button>
        </div>
        <pre className={style.mcpGuideCode}>{current.content}</pre>
        <h4 className={style.mcpGuideTitle}>开始使用</h4>
        <p className={style.mcpGuideText}>重启或刷新客户端的 MCP 列表，确认 modules-dev 已连接，然后直接对话。</p>
        <div className={style.mcpPrompt}>
            <pre>{MCP_PROMPT}</pre>
            <button type="button" onClick={() => copy('prompt', MCP_PROMPT)}>{copied === 'prompt' ? '已复制' : '复制示例提问'}</button>
        </div>
    </div>;
};

const Panel = ({panel}) => {
    const bodyRef = useRef(null);
    const stickToBottom = useRef(true);
    const [expanded, setExpanded] = useState({});

    useEffect(() => {
        const node = bodyRef.current;
        if (node && panel.follow && stickToBottom.current) {
            node.scrollTop = node.scrollHeight;
        }
    }, [panel.lines, panel.follow, expanded]);

    return <section className={`${style.panel} ${style[panel.kind]}`}>
        <div className={style.panelHead}>
            <span className={style.panelTitle}>{panel.title}</span>
            {panel.meta ? <span className={style.panelMeta}>{panel.meta}</span> : null}
        </div>
        <div
            className={style.panelBody}
            ref={bodyRef}
            onScroll={event => {
                const node = event.currentTarget;
                stickToBottom.current = node.scrollHeight - node.scrollTop - node.clientHeight < 24;
            }}
        >
            {panel.lines.map((line, index) => {
                const key = line.id || `${panel.key}-${index}`;
                const open = !!expanded[key];
                const hasStack = Array.isArray(line.stack) && line.stack.length > 0;
                return <div key={key} className={`${style.line} ${style[line.tone] || ''}`}>
                    {hasStack ? <button
                        type="button"
                        className={style.stackToggle}
                        aria-expanded={open}
                        onClick={() => setExpanded(prev => Object.assign({}, prev, {[key]: !prev[key]}))}
                    >
                        <span className={style.stackMark}>{open ? '▾' : '▸'}</span>
                        <span>{line.text || ' '}</span>
                    </button> : (line.text || ' ')}
                    {hasStack && open ? line.stack.map((frame, frameIndex) => <div
                        key={`${key}-frame-${frameIndex}`}
                        className={style.stackFrame}
                    >{frame || ' '}</div>) : null}
                </div>;
            })}
        </div>
    </section>;
};

const Terminal = createWithRemoteLoader({
    modules: ['components-core:Layout@Page', 'components-core:Modal@useModal']
})(({remoteModules}) => {
    const [Page, useModal] = remoteModules;
    const modal = useModal();
    const [logs, setLogs] = useState([]);
    const [commands, setCommands] = useState([]);
    const [error, setError] = useState('');

    useEffect(() => {
        let cancelled = false;
        const load = () => {
            fetch(LOGS_URL).then(res => res.json()).then(payload => {
                if (cancelled) {
                    return;
                }
                if (payload && payload.error) {
                    setError(payload.error);
                    return;
                }
                setError('');
                setLogs(Array.isArray(payload && payload.logs) ? payload.logs : []);
                setCommands(Array.isArray(payload && payload.commands) ? payload.commands : []);
            }).catch(err => {
                if (!cancelled) {
                    setError(err.message || '日志加载失败');
                }
            });
        };
        load();
        const timer = setInterval(load, 1000);
        return () => {
            cancelled = true;
            clearInterval(timer);
        };
    }, []);

    const panels = useMemo(() => buildPanels(logs, commands), [logs, commands]);
    const status = useMemo(() => compileStatus(logs), [logs]);
    const projectName = useMemo(() => readProjectName(logs), [logs]);
    const [left, ...right] = panels;
    const localUrl = typeof window !== 'undefined' ? window.location.origin : '';
    const mcpUrl = buildDevMcpUrl(localUrl);
    const openMcpGuide = () => {
        modal({
            title: '安装 MCP',
            size: 'large',
            footer: null,
            maskClosable: true,
            children: <McpInstallGuide mcpUrl={mcpUrl}/>
        });
    };

    return <Page noPadding noMargin menu={null}>
        <div className={`${style.screen} ${style[status.kind]}`}>
            <header className={style.header}>
                <div className={style.titleRow}>
                    <span className={style.badge}>{projectName}</span>
                    <span className={style.signature}>Powered by <b>kne-union</b> https://github.com/kne-union</span>
                </div>
                <div className={style.url}>
                    <span>Local</span>
                    <span className={style.urlValue}>{localUrl}</span>
                    <button type="button" className={style.mcpToggle} onClick={openMcpGuide}>安装 MCP</button>
                </div>
                <div className={style.status}>
                    <span>{MARKS[status.kind]} {error || status.title}</span>
                </div>
            </header>
            <div className={style.body}>
                {left ? <div className={style.left}><Panel panel={left}/></div> : null}
                {right.length ? <div className={style.right}>{right.map(panel => <Panel key={panel.key} panel={panel}/>)}</div> : null}
            </div>
        </div>
    </Page>;
});

export default Terminal;
