const {createMcpHandler, McpServer} = require('@modelcontextprotocol/server');
const {toNodeHandler} = require('@modelcontextprotocol/node');
const {z} = require('zod');
const {sharedCache} = require('./dev-log-cache');

const MCP_PATH = '/modules-dev-mcp';
const MCP_LEVEL = {log: 'info', warn: 'warning', error: 'error'};

const duplicateKey = record => [record.source, record.level, record.command || '', record.message].join('\0');

const dedupeLogs = logs => {
    const latest = new Map();
    logs.forEach(record => {
        latest.set(duplicateKey(record), record);
    });
    return Array.from(latest.values()).sort((left, right) => Date.parse(left.time) - Date.parse(right.time));
};

const applyLimit = (logs, limit) => {
    if (limit === undefined || limit === null || limit === '') {
        return logs;
    }
    const size = Number(limit);
    if (!Number.isFinite(size) || size <= 0) {
        throw new Error('Invalid limit');
    }
    return logs.length > size ? logs.slice(logs.length - size) : logs;
};

const queryLogs = (cache, args = {}) => {
    const dedupe = args.dedupe === true;
    const logs = cache.query({
        since: args.since,
        until: args.until,
        source: args.source,
        level: args.level,
        limit: dedupe ? undefined : args.limit
    });
    if (!dedupe) {
        return logs;
    }
    return applyLimit(dedupeLogs(logs), args.limit);
};

const matchFilter = (record, args = {}) => {
    if (args.source && record.source !== args.source) {
        return false;
    }
    if (args.level && record.level !== args.level) {
        return false;
    }
    return true;
};

const waitForNextLog = (signal, timeoutMs = 15000) => new Promise(resolve => {
    const timer = setTimeout(resolve, timeoutMs);
    const onAbort = () => {
        clearTimeout(timer);
        resolve();
    };
    if (signal) {
        if (signal.aborted) {
            onAbort();
            return;
        }
        signal.addEventListener('abort', onAbort, {once: true});
    }
});

const createLogMcpServer = (cache = sharedCache) => {
    const server = new McpServer({
        name: 'modules-dev',
        version: '2.5.0'
    }, {
        capabilities: {
            logging: {},
            tools: {}
        }
    });

    server.registerTool('get_logs', {
        title: 'Get logs',
        description: [
            'Query cached development logs by time range.',
            'since / until accept an ISO time or epoch milliseconds and form a closed interval.',
            'Only since: from that time to now. Only until: from the oldest cached record to that time. Neither: current cache.',
            'Combine with source (frontend|backend|compiler), level (log|warn|error) and limit.',
            'dedupe=true keeps one record for the same source, level, command and message, using the latest occurrence, then applies limit.',
            'Results stay in time ascending order. Records already dropped from the 5000-entry cache cannot be returned.',
            'Example: {"since":"2026-12-23T08:00:00.000Z","until":"2026-12-23T08:10:00.000Z","source":"frontend","level":"error"}'
        ].join(' '),
        inputSchema: z.object({
            since: z.union([z.string(), z.number()]).optional().describe('Inclusive start time, ISO string or epoch milliseconds'),
            until: z.union([z.string(), z.number()]).optional().describe('Inclusive end time, ISO string or epoch milliseconds'),
            source: z.enum(['frontend', 'backend', 'compiler']).optional().describe('Log source'),
            level: z.enum(['log', 'warn', 'error']).optional().describe('Log level'),
            limit: z.number().int().positive().optional().describe('Maximum number of newest matching records'),
            dedupe: z.boolean().optional().describe('When true, drop duplicate logs and keep the latest one')
        })
    }, async args => {
        try {
            const logs = queryLogs(cache, args || {});
            return {
                content: [{type: 'text', text: JSON.stringify({logs})}]
            };
        } catch (error) {
            return {
                isError: true,
                content: [{type: 'text', text: error.message}]
            };
        }
    });

    server.registerTool('watch_logs', {
        title: 'Watch logs',
        description: 'Keep the MCP SSE stream open and emit new development logs until the client cancels. Optional source and level filters match get_logs.',
        inputSchema: z.object({
            source: z.enum(['frontend', 'backend', 'compiler']).optional().describe('Log source'),
            level: z.enum(['log', 'warn', 'error']).optional().describe('Log level')
        })
    }, async (args, ctx) => {
        const pending = [];
        let wake = null;
        const unsubscribe = cache.subscribe(record => {
            if (!matchFilter(record, args || {})) {
                return;
            }
            pending.push(record);
            if (wake) {
                wake();
            }
        });
        let progress = 0;
        try {
            while (!ctx.mcpReq.signal.aborted) {
                while (pending.length && !ctx.mcpReq.signal.aborted) {
                    const record = pending.shift();
                    progress += 1;
                    await ctx.mcpReq.log(MCP_LEVEL[record.level] || 'info', record);
                    if (ctx.mcpReq._meta && ctx.mcpReq._meta.progressToken !== undefined) {
                        await ctx.mcpReq.notify({
                            method: 'notifications/progress',
                            params: {
                                progressToken: ctx.mcpReq._meta.progressToken,
                                progress,
                                message: record.message
                            }
                        });
                    }
                }
                if (ctx.mcpReq.signal.aborted) {
                    break;
                }
                await new Promise(resolve => {
                    wake = resolve;
                    waitForNextLog(ctx.mcpReq.signal).then(resolve);
                });
                wake = null;
            }
        } finally {
            unsubscribe();
        }
        return {
            content: [{type: 'text', text: 'watch_logs stopped'}]
        };
    });

    return server;
};

const createLogMcpHandler = (cache = sharedCache) => {
    const handler = createMcpHandler(() => createLogMcpServer(cache), {
        responseMode: 'sse',
        legacy: 'stateless'
    });
    return {
        handler,
        nodeHandler: toNodeHandler(handler)
    };
};

const sharedMcp = createLogMcpHandler(sharedCache);

const handleMcpRequest = (req, res, cache = sharedCache) => {
    const target = cache === sharedCache ? sharedMcp : createLogMcpHandler(cache);
    return target.nodeHandler(req, res);
};

module.exports = {
    MCP_PATH,
    handleMcpRequest,
    createLogMcpServer,
    createLogMcpHandler,
    queryLogs
};
