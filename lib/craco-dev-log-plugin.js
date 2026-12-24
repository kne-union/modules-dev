const fs = require('fs');
const os = require('os');
const path = require('path');
const {sharedCache} = require('./dev-log-cache');
const {attachReactScriptsBridge, readCompileProgress} = require('./dev-log-bridge');
const {MCP_PATH, handleMcpRequest} = require('./dev-log-mcp');
const {writeRequestDetail, writeActionDetail, readRequestDetail, clearDetailDirs, clearStaleDetailDirs} = require('./dev-log-request-store');
const {readSwitches, updateSwitches} = require('./dev-log-switches');

const LOGS_PATH = '/modules-dev-logs';
const COLLECTOR_PATH = '/modules-dev-log-collector.js';
const COLLECTOR_FILE = path.join(__dirname, 'dev-log-collector.js');

const requestPort = req => {
    const host = String((req && req.headers && req.headers.host) || '');
    if (host.startsWith('[')) {
        const matched = host.match(/\]:(\d+)$/);
        if (matched) {
            return matched[1];
        }
    } else {
        const index = host.lastIndexOf(':');
        if (index !== -1 && host.indexOf(':') === index) {
            return host.slice(index + 1);
        }
    }
    return req && req.socket && req.socket.localPort ? String(req.socket.localPort) : '';
};

const lanIPv4 = () => {
    const nets = os.networkInterfaces();
    const names = Object.keys(nets);
    for (let i = 0; i < names.length; i += 1) {
        const list = nets[names[i]] || [];
        for (let j = 0; j < list.length; j += 1) {
            const net = list[j];
            const family = net && (net.family === 'IPv4' || net.family === 4);
            if (family && !net.internal && net.address) {
                return net.address;
            }
        }
    }
    return '';
};

let lastCompile = null;

const recordCompileDone = (stats, startedAt) => {
    const start = stats && typeof stats.startTime === 'number' ? stats.startTime : startedAt;
    const end = stats && typeof stats.endTime === 'number' ? stats.endTime : Date.now();
    lastCompile = {
        endedAt: new Date(end).toISOString(),
        durationMs: start ? Math.max(0, end - start) : null
    };
    return lastCompile;
};

const resetCompileTiming = () => {
    lastCompile = null;
};

const readProjectDir = () => process.cwd();

const buildNetworkUrl = req => {
    const address = lanIPv4();
    const port = requestPort(req);
    if (!address || !port) {
        return '';
    }
    const forwarded = String((req.headers && req.headers['x-forwarded-proto']) || '').split(',')[0].trim();
    const protocol = forwarded || (req.socket && req.socket.encrypted ? 'https' : 'http');
    return `${protocol}://${address}:${port}`;
};

const readStartCommands = (argv = process.argv) => {
    const commands = [];
    argv.forEach((arg, index) => {
        let value = '';
        if (arg === '--cmd') {
            value = argv[index + 1] || '';
        } else if (String(arg).startsWith('--cmd=')) {
            value = String(arg).slice('--cmd='.length);
        } else {
            return;
        }
        const colon = value.indexOf(':');
        if (colon < 0) {
            return;
        }
        const [name, ...options] = value.slice(0, colon).split(',').map(part => part.trim());
        if (!name) {
            return;
        }
        commands.push({
            name,
            hidden: options.includes('hidden'),
            main: false,
            left: options.includes('left'),
            right: options.includes('right'),
            before: options.includes('before')
        });
    });
    const main = commands.find(item => item.left) || commands.find(item => !item.right && !item.hidden);
    return commands.map(item => Object.assign(item, {main: item === main}));
};

const readBody = req => new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', chunk => chunks.push(chunk));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
});

const writeJson = (res, status, payload) => {
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.end(JSON.stringify(payload));
};

const parseQuery = url => {
    const query = {};
    const index = String(url || '').indexOf('?');
    if (index < 0) {
        return query;
    }
    new URLSearchParams(String(url).slice(index + 1)).forEach((value, key) => {
        query[key] = value;
    });
    return query;
};

const matchPath = (req, pathname) => {
    const url = String(req.url || '').split('?')[0];
    return url === pathname;
};

const collectorMiddleware = (req, res, next) => {
    if (!matchPath(req, COLLECTOR_PATH)) {
        return next();
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.statusCode = 405;
        return res.end();
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    // Ship the current switches with the script so the first requests of a page are recorded too.
    res.end(req.method === 'HEAD' ? undefined
        : `window.__MODULES_DEV_LOG_SWITCHES__ = ${JSON.stringify(readSwitches())};\n${fs.readFileSync(COLLECTOR_FILE, 'utf8')}`);
};

const logsMiddleware = (cache => (req, res, next) => {
    if (!matchPath(req, LOGS_PATH)) {
        return next();
    }
    if (req.method === 'OPTIONS') {
        res.statusCode = 204;
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
        res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
        return res.end();
    }
    if (req.method === 'POST') {
        return readBody(req).then(text => {
            const payload = text ? JSON.parse(text) : {};
            if (payload && payload.switches && typeof payload.switches === 'object') {
                writeJson(res, 200, {switches: updateSwitches(payload.switches)});
                return;
            }
            const logs = Array.isArray(payload) ? payload : payload.logs;
            if (!Array.isArray(logs)) {
                writeJson(res, 400, {error: 'logs must be an array'});
                return;
            }
            logs.forEach(item => {
                const posted = item && item.source;
                const source = posted === 'action' || posted === 'request' ? posted : 'frontend';
                const record = Object.assign({}, item, {source});
                delete record.detail;
                if ((source === 'request' || source === 'action') && item && item.detail && typeof item.detail === 'object') {
                    try {
                        record.detail = source === 'action' ? writeActionDetail(item.detail) : writeRequestDetail(item.detail);
                    } catch (error) {
                        // Keep the summary even if the detail file cannot be written.
                    }
                }
                cache.push(record);
            });
            writeJson(res, 200, {ok: true, size: cache.size()});
        }).catch(error => {
            writeJson(res, 400, {error: error.message || 'Invalid log payload'});
        });
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
        try {
            const query = parseQuery(req.url);
            if (query.switches) {
                writeJson(res, 200, {switches: readSwitches()});
                return;
            }
            if (query.detail) {
                try {
                    writeJson(res, 200, readRequestDetail(query.detail));
                } catch (error) {
                    writeJson(res, 404, {error: 'request detail not found'});
                }
                return;
            }
            const logs = cache.query(query);
            writeJson(res, 200, {
                logs,
                switches: readSwitches(),
                commands: readStartCommands(),
                networkUrl: buildNetworkUrl(req),
                projectDir: readProjectDir(),
                lastCompile,
                compileProgress: readCompileProgress()
            });
        } catch (error) {
            writeJson(res, 400, {error: error.message});
        }
        return;
    }
    res.statusCode = 405;
    res.end();
})(sharedCache);

const mcpMiddleware = (req, res, next) => {
    if (!matchPath(req, MCP_PATH)) {
        return next();
    }
    Promise.resolve(handleMcpRequest(req, res, sharedCache)).catch(error => {
        if (!res.headersSent) {
            res.statusCode = 500;
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.end(JSON.stringify({error: error.message || 'MCP request failed'}));
        }
    });
};


const findHtmlWebpackPlugin = webpackConfig => {
    const plugin = (webpackConfig.plugins || []).find(item => item && item.constructor && item.constructor.name === 'HtmlWebpackPlugin');
    return plugin ? plugin.constructor : null;
};

let sessionCleanupRegistered = false;

const clearSessionLogs = () => {
    sharedCache.clearSources(['action', 'request']);
    clearDetailDirs();
};

const registerSessionCleanup = compiler => {
    if (!sessionCleanupRegistered) {
        sessionCleanupRegistered = true;
        clearStaleDetailDirs();
        // react-scripts turns SIGINT / SIGTERM into process.exit(), which fires this.
        process.on('exit', clearSessionLogs);
    }
    if (compiler && compiler.hooks && compiler.hooks.shutdown) {
        compiler.hooks.shutdown.tap('ModulesDevLogCleanup', clearSessionLogs);
    }
};

const CracoDevLogPlugin = {
    overrideCracoConfig: ({cracoConfig}) => {
        attachReactScriptsBridge(sharedCache);
        return cracoConfig;
    },
    overrideDevServerConfig: ({devServerConfig}) => {
        attachReactScriptsBridge(sharedCache);
        registerSessionCleanup();
        // Full-screen overlay blocks 组件 / 接口 / 终端. Errors stay in the terminal and the top bar.
        devServerConfig.client = Object.assign({}, devServerConfig.client, {
            overlay: {
                errors: false,
                warnings: false,
                runtimeErrors: false
            }
        });
        const originalSetupMiddlewares = devServerConfig.setupMiddlewares;
        devServerConfig.setupMiddlewares = (middlewares, devServer) => {
            const list = originalSetupMiddlewares ? originalSetupMiddlewares(middlewares, devServer) : middlewares;
            list.unshift(
                {name: 'modules-dev-log-collector', middleware: collectorMiddleware},
                {name: 'modules-dev-logs', middleware: logsMiddleware},
                {name: 'modules-dev-mcp', middleware: mcpMiddleware}
            );
            return list;
        };
        return devServerConfig;
    },
    overrideWebpackConfig: ({webpackConfig, context}) => {
        if (!context || context.env !== 'development') {
            return webpackConfig;
        }
        const HtmlWebpackPlugin = findHtmlWebpackPlugin(webpackConfig);
        const canInjectCollector = HtmlWebpackPlugin && typeof HtmlWebpackPlugin.getHooks === 'function';
        webpackConfig.plugins.push({
            apply(compiler) {
                registerSessionCleanup(compiler);
                let compileStartedAt = 0;
                compiler.hooks.compile.tap('ModulesDevCompileTiming', () => {
                    compileStartedAt = Date.now();
                });
                compiler.hooks.done.tap('ModulesDevCompileTiming', stats => {
                    recordCompileDone(stats, compileStartedAt);
                });
                if (!canInjectCollector) {
                    return;
                }
                compiler.hooks.compilation.tap('ModulesDevLogCollector', compilation => {
                    HtmlWebpackPlugin.getHooks(compilation).alterAssetTagGroups.tap('ModulesDevLogCollector', data => {
                        data.headTags.unshift({
                            tagName: 'script',
                            voidTag: false,
                            attributes: {src: COLLECTOR_PATH},
                            meta: {plugin: 'modules-dev-log-collector'}
                        });
                        return data;
                    });
                });
            }
        });
        return webpackConfig;
    }
};

module.exports = CracoDevLogPlugin;
module.exports.LOGS_PATH = LOGS_PATH;
module.exports.COLLECTOR_PATH = COLLECTOR_PATH;
module.exports.MCP_PATH = MCP_PATH;
module.exports.collectorMiddleware = collectorMiddleware;
module.exports.logsMiddleware = logsMiddleware;
module.exports.mcpMiddleware = mcpMiddleware;
module.exports.readStartCommands = readStartCommands;
module.exports.buildNetworkUrl = buildNetworkUrl;
module.exports.recordCompileDone = recordCompileDone;
module.exports.resetCompileTiming = resetCompileTiming;
module.exports.readProjectDir = readProjectDir;
module.exports.clearSessionLogs = clearSessionLogs;
