const fs = require('fs');
const path = require('path');
const {sharedCache} = require('./dev-log-cache');
const {attachReactScriptsBridge} = require('./dev-log-bridge');
const {MCP_PATH, handleMcpRequest} = require('./dev-log-mcp');

const LOGS_PATH = '/modules-dev-logs';
const COLLECTOR_PATH = '/modules-dev-log-collector.js';
const COLLECTOR_FILE = path.join(__dirname, 'dev-log-collector.js');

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
    res.end(req.method === 'HEAD' ? undefined : fs.readFileSync(COLLECTOR_FILE));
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
            const logs = Array.isArray(payload) ? payload : payload.logs;
            if (!Array.isArray(logs)) {
                writeJson(res, 400, {error: 'logs must be an array'});
                return;
            }
            logs.forEach(item => {
                cache.push(Object.assign({}, item, {source: 'frontend'}));
            });
            writeJson(res, 200, {ok: true, size: cache.size()});
        }).catch(error => {
            writeJson(res, 400, {error: error.message || 'Invalid log payload'});
        });
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
        try {
            const logs = cache.query(parseQuery(req.url));
            writeJson(res, 200, {logs, commands: readStartCommands()});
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

const CracoDevLogPlugin = {
    overrideCracoConfig: ({cracoConfig}) => {
        attachReactScriptsBridge(sharedCache);
        return cracoConfig;
    },
    overrideDevServerConfig: ({devServerConfig}) => {
        attachReactScriptsBridge(sharedCache);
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
        if (!HtmlWebpackPlugin || typeof HtmlWebpackPlugin.getHooks !== 'function') {
            return webpackConfig;
        }
        webpackConfig.plugins.push({
            apply(compiler) {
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
