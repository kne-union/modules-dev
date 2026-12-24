import React, {useEffect, useMemo, useRef, useState} from 'react';
import {createWithRemoteLoader} from '@kne/remote-loader';
import {Button, Checkbox, Input, Popconfirm, Segmented, Spin, Switch, Typography} from 'antd';
import JsonView from '@kne/json-view';
import '@kne/json-view/dist/index.css';
import {buildDevMcpUrl, buildMcpServerName, getDevMcpClients} from './mcpInstall';
import {describeAction, formatClock, parseActionMessage, parseRequestMessage} from './logMessage';
import {ApiOperation} from './ApiDoc';
import {readAccessToken} from './openApiDoc';
import {buildReplay, isSafeMethod, replayBlockedReason, splitRequestUrl} from './requestDetail';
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
        if (item.source === 'backend' && item.command && item.command !== 'proxy' && !names.includes(item.command)) {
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

    // Proxy stays last, below Frontend.
    const proxyLogs = logs.filter(item => item.source === 'backend' && item.command === 'proxy');
    if (proxyLogs.length) {
        panels.push({
            key: 'proxy',
            title: 'Proxy',
            kind: 'compiling',
            meta: String(proxyLogs.length),
            follow: true,
            lines: proxyLogs.map(item => ({
                text: item.message,
                tone: 'log'
            }))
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

const formatCompileMeta = lastCompile => {
    if (!lastCompile || !lastCompile.endedAt) {
        return '';
    }
    const durationMs = Number(lastCompile.durationMs);
    const seconds = Number.isFinite(durationMs) ? `${(durationMs / 1000).toFixed(1)}s` : '';
    const ended = new Date(lastCompile.endedAt);
    const time = Number.isNaN(ended.getTime()) ? '' : ended.toTimeString().slice(0, 8);
    return [seconds, time].filter(Boolean).join('   ');
};

const compileStatus = (logs, lastCompile, compileProgress) => {
    if (compileProgress && compileProgress.running) {
        return {kind: 'compiling', title: compileProgress.label || 'Compiling'};
    }
    const compileLogs = latestCompileLogs(logs);
    if (!compileLogs.length) {
        // A successful compile used to emit no compiler log. Once the dev server
        // has recorded a finished compile, do not stay on Compiling.
        if (lastCompile && lastCompile.endedAt) {
            return {kind: 'success', title: 'Compiled successfully'};
        }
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

const MCP_PROMPT = '用 get_logs 查询最近的开发日志；重复日志加上 dedupe: true。操作日志把 source 设为 action，接口请求日志把 source 设为 request。详情在日志的 detail 缓存文件里，需要时再读该文件。日志来自所有浏览器和窗口，clientId 标识浏览器，windowId 标识窗口，用同一个 windowId 可以把前端报错、操作和请求对应起来。再用 watch_logs 看之后新产生的日志。';

const McpInstallGuide = ({mcpUrl, networkMcpUrl, serverName}) => {
    const [copied, setCopied] = useState('');
    const [clientKey, setClientKey] = useState('cursor');
    const clients = getDevMcpClients(mcpUrl, serverName);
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
        <div className={style.mcpAddresses}>
            <div className={style.mcpGuideRow}>
                <span>Local</span>
                <code>{mcpUrl}</code>
                <button type="button" onClick={() => copy('url', mcpUrl)}>{copied === 'url' ? '已复制' : '复制'}</button>
            </div>
            {networkMcpUrl && networkMcpUrl !== mcpUrl ? <div className={style.mcpGuideRow}>
                <span>Network</span>
                <code>{networkMcpUrl}</code>
                <button type="button" onClick={() => copy('network', networkMcpUrl)}>{copied === 'network' ? '已复制' : '复制'}</button>
            </div> : null}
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
        <p className={style.mcpGuideText}>重启或刷新客户端的 MCP 列表，确认 {serverName} 已连接，然后直接对话。</p>
        <div className={style.mcpPrompt}>
            <pre>{MCP_PROMPT}</pre>
            <button type="button" onClick={() => copy('prompt', MCP_PROMPT)}>{copied === 'prompt' ? '已复制' : '复制示例提问'}</button>
        </div>
    </div>;
};

// Switches live on the dev server so they apply to every browser and window.
const saveLogSwitch = (source, enabled) => fetch(LOGS_URL, {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({switches: {[source]: enabled}})
}).catch(() => {
    // The next poll restores the real state.
});

const detailIdFromPath = file => {
    const base = String(file || '').split(/[/\\]/).pop() || '';
    return base.endsWith('.json') ? base.slice(0, -5) : '';
};

const LOG_LIMIT = 500;

const LOG_TYPES = {
    action: {
        title: '操作日志',
        placeholder: '搜索控件或页面',
        emptyHint: '去业务页面点击、输入或提交，记录会出现在这里。modules-dev 自带页面上的操作不会记录。'
    },
    request: {
        title: '请求日志',
        placeholder: '搜索地址、方法或状态码',
        emptyHint: '去业务页面触发一次接口，记录会出现在这里。'
    }
};

const readRequestRow = message => {
    const {method, url, status, duration, error, page} = parseRequestMessage(message);
    return {tag: method, main: url, status, duration, sub: [error, page].filter(Boolean).join(' · ')};
};

const readActionRow = message => {
    const {type, label, target, page} = parseActionMessage(message);
    return {type, tag: label, main: target, sub: page};
};

const buildLogRows = (source, logs) => {
    const seen = {};
    return logs.map(item => {
        const message = String(item.message || '');
        const base = `${item.time}|${message}`;
        seen[base] = (seen[base] || 0) + 1;
        return Object.assign({
            key: `${base}|${seen[base]}`,
            time: formatClock(item.time),
            level: item.level,
            detail: item.detail || '',
            message
        }, source === 'request' ? readRequestRow(message) : readActionRow(message));
    }).reverse();
};

const parseBody = part => {
    if (!part || typeof part.body !== 'string') {
        return part;
    }
    try {
        return Object.assign({}, part, {body: JSON.parse(part.body)});
    } catch (error) {
        return part;
    }
};

const readResponse = async res => {
    const headers = {};
    res.headers.forEach((value, key) => {
        headers[key] = value;
    });
    return parseBody({status: res.status, headers, body: await res.text()});
};

const statusLevel = status => !status || status >= 500 ? 'error' : status >= 400 ? 'warn' : 'log';

// useModal must run inside the log modal so that the document opens above it.
const ApiDocButton = createWithRemoteLoader({
    modules: ['components-core:Modal@useModal']
})(({remoteModules, preset, apiDocUrl, method, url}) => {
    const [useModal] = remoteModules;
    const modal = useModal();
    return <Button size="small" onClick={() => modal({
        title: '接口文档',
        size: 'large',
        footer: null,
        maskClosable: true,
        children: <ApiOperation preset={preset} apiDocUrl={apiDocUrl} method={method} url={url}/>
    })}>接口文档</Button>;
});

const RequestHead = ({row, request, replaying, onReplay, preset, apiDocUrl}) => {
    const {path, query} = splitRequestUrl(request ? request.url : row.main, window.location.origin);
    const blocked = request ? replayBlockedReason(request) : '详情还没有加载';
    const needConfirm = !isSafeMethod(row.tag);
    const replayButton = <Button
        size="small"
        loading={replaying}
        disabled={!!blocked}
        onClick={needConfirm ? undefined : onReplay}
    >重放</Button>;
    return <div className={style.requestHead}>
        <div className={style.requestLine}>
            <span className={`${style.requestMethod} ${style[`requestMethod_${String(row.tag).toLowerCase()}`] || ''}`}>{row.tag}</span>
            <Typography.Text code className={style.requestPath} copyable={{text: request ? request.url : row.main}}>{path}</Typography.Text>
        </div>
        {query.length ? <dl className={style.requestQuery}>
            {query.map((item, index) => <div key={index}><dt>{item.name}</dt><dd>{item.value}</dd></div>)}
        </dl> : null}
        <div className={style.requestFoot}>
            <span className={style.requestMeta}>
                {row.status ? <b className={style[`logStatus_${row.level}`]}>{row.status}</b> : null}
                <span>{row.duration}</span>
                <span>{row.time}</span>
            </span>
            <span className={style.requestActions}>
                {apiDocUrl ? <ApiDocButton preset={preset} apiDocUrl={apiDocUrl} method={row.tag} url={request ? request.url : row.main}/> : null}
                {needConfirm && !blocked ? <Popconfirm
                    title={`重新发送这个 ${row.tag} 请求？`}
                    description="会真实调用接口，可能再次写入或删除数据。"
                    okText="重放"
                    cancelText="取消"
                    onConfirm={() => {
                        onReplay();
                    }}
                >{replayButton}</Popconfirm> : <span title={blocked || '用相同参数重新发送'}>{replayButton}</span>}
            </span>
        </div>
    </div>;
};

const ActionHead = ({row, detail}) => {
    const {name, facts} = detail ? describeAction(detail) : {name: row.main, facts: []};
    return <div className={style.requestHead}>
        <div className={style.requestLine}>
            <span className={`${style.requestMethod} ${style[`actionType_${row.type}`] || ''}`}>{row.tag || '操作'}</span>
            <span className={style.actionName}>{name}</span>
            <span className={style.requestMeta}>{row.time}</span>
        </div>
        {facts.length ? <dl className={`${style.requestQuery} ${style.actionFacts}`}>
            {facts.map(item => <div key={item.label}>
                <dt>{item.label}</dt>
                <dd>
                    {item.code ? <Typography.Text code copyable={{text: item.text}}>{item.text}</Typography.Text> : item.text}
                    {item.note ? <span className={style.actionNote}>{item.note}</span> : null}
                </dd>
            </div>)}
        </dl> : null}
    </div>;
};

const LogDetail = ({source, row, preset, apiDocUrl}) => {
    const [state, setState] = useState({loading: true});
    const [view, setView] = useState('response');
    const [replay, setReplay] = useState(null);
    const [copied, setCopied] = useState(false);
    const alive = useRef(true);

    useEffect(() => {
        alive.current = true;
        return () => {
            alive.current = false;
        };
    }, []);

    useEffect(() => {
        let cancelled = false;
        const id = detailIdFromPath(row.detail);
        if (!id) {
            setState({error: '这条记录只有摘要，没有详情文件。'});
            return undefined;
        }
        fetch(`${LOGS_URL}?detail=${encodeURIComponent(id)}`).then(res => res.json().then(payload => {
            if (!res.ok) {
                throw new Error('详情文件不存在，可能已被清理。');
            }
            return payload;
        })).then(payload => {
            if (!cancelled) {
                setState({raw: payload, data: source === 'request' ? Object.assign({}, payload, {
                    request: parseBody(payload.request),
                    response: parseBody(payload.response)
                }) : payload});
            }
        }).catch(err => {
            if (!cancelled) {
                setState({error: err.message || '详情加载失败'});
            }
        });
        return () => {
            cancelled = true;
        };
    }, [source, row.detail]);

    const runReplay = async () => {
        setReplay({running: true});
        let started = Date.now();
        let result;
        try {
            const accessToken = await readAccessToken(preset);
            const {url, options} = buildReplay(state.raw.request, {
                origin: window.location.origin,
                page: state.raw.page,
                accessToken
            });
            started = Date.now();
            result = await readResponse(await fetch(url, options));
        } catch (err) {
            result = {status: 0, error: err.message || '请求失败'};
        }
        if (alive.current) {
            setReplay({data: result, duration: Date.now() - started, count: started});
            setView('replay');
        }
    };

    const replayed = replay && replay.data ? replay : null;
    const currentView = view === 'replay' && !replayed ? 'response' : view;
    let data = state.data;
    if (state.data && source === 'request' && currentView !== 'all') {
        data = currentView === 'replay' ? replayed.data : state.data[currentView];
    }

    return <div className={style.logDetail}>
        {source === 'request' ? <>
            <RequestHead
                row={row}
                request={state.raw && state.raw.request}
                replaying={!!replay && !!replay.running}
                onReplay={runReplay}
                preset={preset}
                apiDocUrl={apiDocUrl}
            />
            <div className={style.requestTabs}>
                <Segmented
                    size="small"
                    value={currentView}
                    onChange={setView}
                    options={[
                        {label: '响应', value: 'response'},
                        {label: '请求', value: 'request'},
                        {label: '全部', value: 'all'}
                    ].concat(replayed ? [{label: '重放结果', value: 'replay'}] : [])}
                />
                {currentView === 'replay' ? <span className={style.requestMeta}>
                    <b className={style[`logStatus_${statusLevel(replayed.data.status)}`]}>{replayed.data.status || '失败'}</b>
                    <span>{replayed.duration}ms</span>
                </span> : null}
            </div>
        </> : <ActionHead row={row} detail={state.raw}/>}
        <div className={`${style.logDetailBody} ${source === 'action' ? style.actionBody : ''}`}>
            {state.loading ? <div className={style.logEmpty}><Spin/></div> : null}
            {state.error ? <div className={style.logEmpty}>{state.error}</div> : null}
            {state.data ? <JsonView key={`${currentView}-${currentView === 'replay' ? replayed.count : ''}`} data={data} theme="light" collapsedFrom={4}/> : null}
        </div>
        {state.data ? <div className={style.logDetailFile}>
            <code title={row.detail}>{row.detail}</code>
            <Button size="small" onClick={() => copyText(row.detail).then(() => setCopied(true)).catch(() => setCopied(false))}>{copied ? '已复制' : '复制路径'}</Button>
        </div> : null}
    </div>;
};

const LogViewer = ({source, onToggle, preset, apiDocUrl}) => {
    const type = LOG_TYPES[source];
    const [logs, setLogs] = useState(null);
    const [error, setError] = useState('');
    const [recording, setRecording] = useState(true);
    const [keyword, setKeyword] = useState('');
    const [onlyFailed, setOnlyFailed] = useState(false);
    const [selected, setSelected] = useState(null);

    useEffect(() => {
        let cancelled = false;
        let timer = 0;
        const load = () => {
            fetch(`${LOGS_URL}?source=${source}&limit=${LOG_LIMIT}`).then(res => res.json()).then(payload => {
                if (payload.error) {
                    throw new Error(payload.error);
                }
                if (!cancelled) {
                    setError('');
                    setLogs(payload.logs || []);
                    setRecording(!!(payload.switches && payload.switches[source]));
                }
            }).catch(err => {
                if (!cancelled) {
                    setError(err.message || `${type.title}加载失败`);
                }
            }).then(() => {
                if (!cancelled) {
                    timer = setTimeout(load, 1000);
                }
            });
        };
        load();
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [source, type.title]);

    const rows = useMemo(() => buildLogRows(source, logs || []), [source, logs]);
    const visible = useMemo(() => {
        const text = keyword.trim().toLowerCase();
        return rows.filter(row => (!onlyFailed || row.level !== 'log')
            && (!text || `${row.tag || ''} ${row.message}`.toLowerCase().includes(text)));
    }, [rows, keyword, onlyFailed]);

    const toggle = next => {
        setRecording(next);
        onToggle(next);
    };

    let empty = null;
    if (!logs) {
        empty = error ? null : <Spin/>;
    } else if (!rows.length) {
        empty = recording ? type.emptyHint : <>
            <span>记录未开启</span>
            <Button type="primary" onClick={() => toggle(true)}>开始记录</Button>
        </>;
    } else if (!visible.length) {
        empty = '没有符合条件的记录';
    }

    return <div className={style.logViewer}>
        <div className={style.logToolbar}>
            <Input
                allowClear
                className={style.logSearch}
                value={keyword}
                placeholder={type.placeholder}
                aria-label={type.placeholder}
                onChange={event => setKeyword(event.target.value)}
            />
            {source === 'request' ? <Checkbox checked={onlyFailed} onChange={event => setOnlyFailed(event.target.checked)}>仅异常</Checkbox> : null}
            <span className={style.logCount}>{rows.length >= LOG_LIMIT ? `最近 ${LOG_LIMIT} 条` : `${rows.length} 条`}</span>
            <label className={style.logRecording}>记录 <Switch size="small" checked={recording} onChange={toggle}/></label>
        </div>
        {error ? <div className={style.logError} role="alert">{error}，正在重试</div> : null}
        <div className={style.logSplit}>
            <div className={style.logList}>
                {empty ? <div className={style.logEmpty}>{empty}</div> : visible.map(row => <button
                    type="button"
                    key={row.key}
                    aria-pressed={!!selected && selected.key === row.key}
                    className={`${style.logRow} ${selected && selected.key === row.key ? style.logRowActive : ''}`}
                    onClick={() => setSelected(row)}
                >
                    <span className={style.logTag}>{row.tag}</span>
                    <span className={style.logMain}>
                        <span className={style.logText} title={row.main}>{row.main}</span>
                        {row.sub ? <span className={style.logSub} title={row.sub}>{row.sub}</span> : null}
                    </span>
                    <span className={style.logMeta}>
                        <span>{row.status ? <b className={style[`logStatus_${row.level}`]}>{row.status}</b> : null} {row.duration}</span>
                        <span>{row.time}</span>
                    </span>
                </button>)}
            </div>
            {selected ? <LogDetail key={selected.key} source={source} row={selected} preset={preset} apiDocUrl={apiDocUrl}/> : <div className={`${style.logDetail} ${style.logEmpty}`}>选择一条记录查看详情</div>}
        </div>
    </div>;
};

const LogControl = ({title, count, on, onOpen, onToggle}) => <span className={style.logControl}>
    <button type="button" className={style.logOpen} title={`查看${title}`} onClick={onOpen}>{title}<span className={style.logOpenCount}>{count}</span></button>
    <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={`记录${title}`}
        title={on ? '停止记录' : '开始记录'}
        className={style.logSwitch}
        onClick={() => onToggle(!on)}
    ><span className={style.logSwitchTrack}/></button>
</span>;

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
                    {hasStack ? <div className={style.stackToggle}>
                        <button
                            type="button"
                            className={style.stackMark}
                            aria-expanded={open}
                            aria-label={open ? '收起堆栈' : '展开堆栈'}
                            onClick={() => setExpanded(prev => Object.assign({}, prev, {[key]: !prev[key]}))}
                        >{open ? '▾' : '▸'}</button>
                        <span className={style.lineText}>{line.text || ' '}</span>
                    </div> : (line.text || ' ')}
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
})(({remoteModules, preset, apiDocUrl}) => {
    const [Page, useModal] = remoteModules;
    const modal = useModal();
    const [logs, setLogs] = useState([]);
    const [commands, setCommands] = useState([]);
    const [networkUrl, setNetworkUrl] = useState('');
    const [projectDir, setProjectDir] = useState('');
    const [compileMeta, setCompileMeta] = useState('');
    const [lastCompile, setLastCompile] = useState(null);
    const [compileProgress, setCompileProgress] = useState(null);
    const [error, setError] = useState('');
    const [switches, setSwitches] = useState({});

    useEffect(() => {
        let cancelled = false;
        let timer = 0;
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
                setSwitches((payload && payload.switches) || {});
                setCommands(Array.isArray(payload && payload.commands) ? payload.commands : []);
                setNetworkUrl(payload && payload.networkUrl ? String(payload.networkUrl) : '');
                setProjectDir(payload && payload.projectDir ? String(payload.projectDir) : '');
                setLastCompile(payload && payload.lastCompile ? payload.lastCompile : null);
                setCompileMeta(formatCompileMeta(payload && payload.lastCompile));
                setCompileProgress(payload && payload.compileProgress ? payload.compileProgress : null);
                timer = setTimeout(load, payload && payload.compileProgress && payload.compileProgress.running ? 250 : 1000);
            }).catch(err => {
                if (!cancelled) {
                    setError(err.message || '日志加载失败');
                    timer = setTimeout(load, 1000);
                }
            });
        };
        load();
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, []);

    const panels = useMemo(() => buildPanels(logs, commands), [logs, commands]);
    const status = useMemo(() => compileStatus(logs, lastCompile, compileProgress), [logs, lastCompile, compileProgress]);
    const progressPercent = compileProgress && compileProgress.running
        ? Math.floor(Math.max(0, Math.min(1, Number(compileProgress.ratio) || 0)) * 100)
        : 0;
    const projectName = useMemo(() => readProjectName(logs), [logs]);
    const [left, ...right] = panels;
    const pageOrigin = typeof window !== 'undefined' ? window.location.origin : '';
    const localUrl = typeof window !== 'undefined'
        ? `${window.location.protocol}//localhost${window.location.port ? `:${window.location.port}` : ''}`
        : '';
    const mcpUrl = buildDevMcpUrl(pageOrigin);
    const networkMcpUrl = networkUrl ? buildDevMcpUrl(networkUrl) : '';
    const serverName = buildMcpServerName(projectName);
    const openMcpGuide = () => {
        modal({
            title: '安装 MCP',
            size: 'large',
            footer: null,
            maskClosable: true,
            children: <McpInstallGuide mcpUrl={mcpUrl} networkMcpUrl={networkMcpUrl} serverName={serverName}/>
        });
    };
    const logControls = Object.keys(LOG_TYPES).map(source => {
        const {title} = LOG_TYPES[source];
        const onToggle = next => {
            setSwitches(prev => Object.assign({}, prev, {[source]: next}));
            saveLogSwitch(source, next);
        };
        return <LogControl
            key={source}
            title={title}
            count={logs.filter(item => item.source === source).length}
            on={!!switches[source]}
            onToggle={onToggle}
            onOpen={() => modal({
                title,
                size: 'large',
                footer: null,
                maskClosable: true,
                children: <LogViewer source={source} onToggle={onToggle} preset={preset} apiDocUrl={apiDocUrl}/>
            })}
        />;
    });

    return <Page noPadding noMargin menu={null}>
        <div className={`${style.screen} ${style[status.kind]}`}>
            <header className={style.header}>
                <div className={style.titleRow}>
                    <span className={style.badge}>{projectName}</span>
                    <span className={style.signature}>Powered by <b>kne-union</b> https://github.com/kne-union</span>
                </div>
                {projectDir ? <div className={style.directory}>
                    <span className={style.directoryLabel}>Directory</span>
                    <span className={style.directoryValue} title={projectDir}>{projectDir}</span>
                </div> : null}
                <div className={style.url}>
                    <span>Local</span>
                    <span className={style.urlValue}>{localUrl}</span>
                    {networkUrl ? <>
                        <span className={style.urlNetwork}>Network</span>
                        <span className={style.urlValue}>{networkUrl}</span>
                    </> : null}
                    <button type="button" className={style.mcpToggle} onClick={openMcpGuide}>安装 MCP</button>
                </div>
                <div className={style.status}>
                    <span className={style.statusMain}>
                        <span>{MARKS[status.kind]} {error || status.title}</span>
                        {status.kind === 'compiling' && compileProgress && compileProgress.running ? <>
                            <span className={style.progressTrack}>
                                <span className={style.progressFill} style={{width: `${progressPercent}%`}}/>
                            </span>
                            <span className={style.progressPercent}>{progressPercent}%</span>
                            {compileProgress.detail ? <span className={style.progressDetail}>{compileProgress.detail}</span> : null}
                        </> : null}
                        {compileMeta ? <span className={style.compileMeta}>{compileMeta}</span> : null}
                    </span>
                    <span className={style.logControls}>{logControls}</span>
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
