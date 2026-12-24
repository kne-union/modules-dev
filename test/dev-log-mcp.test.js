const http = require('http');
const {expect} = require('chai');
const {Client, StreamableHTTPClientTransport} = require('@modelcontextprotocol/client');
const {sharedCache} = require('../lib/dev-log-cache');
const {MCP_PATH} = require('../lib/dev-log-mcp');
const plugin = require('../lib/craco-dev-log-plugin');
const remoteComponentsPlugin = require('../lib/craco-remote-components-plugin');

const listen = handler => new Promise(resolve => {
    const server = http.createServer(handler);
    server.listen(0, '127.0.0.1', () => {
        const {port} = server.address();
        resolve({server, origin: `http://127.0.0.1:${port}`});
    });
});

const close = server => new Promise(resolve => server.close(resolve));

describe('modules-dev MCP 与日志接口', () => {
    let server;
    let origin;
    let client;
    let transport;

    beforeEach(async () => {
        sharedCache.clear();
        plugin.resetCompileTiming();
        ({server, origin} = await listen((req, res) => {
            plugin.mcpMiddleware(req, res, () => {
                plugin.logsMiddleware(req, res, () => {
                    res.statusCode = 404;
                    res.end('missing');
                });
            });
        }));
    });

    afterEach(async () => {
        if (client) {
            await client.close().catch(() => {});
            client = null;
        }
        if (transport) {
            await transport.close().catch(() => {});
            transport = null;
        }
        await close(server);
        sharedCache.clear();
    });

    it('POST 上报前端日志后可按时间查询', async () => {
        const posted = await fetch(`${origin}/modules-dev-logs`, {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
                logs: [{
                    time: '2026-12-23T08:00:00.000Z',
                    level: 'error',
                    message: 'browser boom'
                }]
            })
        });
        expect(posted.status).to.equal(200);
        const missed = await fetch(`${origin}/modules-dev-logs?since=2026-12-23T08:00:01.000Z`);
        const missedPayload = await missed.json();
        expect(missedPayload.logs).to.deep.equal([]);
        expect(missedPayload.commands).to.be.an('array');
        expect(missedPayload.projectDir).to.equal(process.cwd());
        expect(missedPayload.lastCompile).to.equal(null);
        expect(missedPayload).to.have.property('compileProgress');
        if (missedPayload.networkUrl) {
            expect(missedPayload.networkUrl).to.match(/^http:\/\/\d+\.\d+\.\d+\.\d+:\d+$/);
        }
        const hit = await fetch(`${origin}/modules-dev-logs?since=2026-12-23T08:00:00.000Z&until=2026-12-23T08:00:00.000Z&level=error`);
        const payload = await hit.json();
        expect(payload.logs).to.have.length(1);
        expect(payload.logs[0].source).to.equal('frontend');
        expect(payload.logs[0].message).to.equal('browser boom');
    });

    it('GET 带上当前项目目录和上次编译耗时', async () => {
        plugin.recordCompileDone({startTime: 1_000, endTime: 3_500});
        const response = await fetch(`${origin}/modules-dev-logs`);
        const payload = await response.json();
        expect(payload.projectDir).to.equal(process.cwd());
        expect(payload.lastCompile.durationMs).to.equal(2500);
        expect(payload.lastCompile.endedAt).to.equal(new Date(3500).toISOString());
    });

    it('能读出 hidden 的 --cmd，供终端页隐藏对应面板', () => {
        const commands = plugin.readStartCommands([
            'node', 'start.js',
            '--cmd', 'server: npm run start-server',
            '--cmd', 'icon,hidden,before: npm run build-icon'
        ]);
        expect(commands).to.deep.equal([
            {name: 'server', hidden: false, main: true, left: false, right: false, before: false},
            {name: 'icon', hidden: true, main: false, left: false, right: false, before: true}
        ]);
    });

    it('官方 Streamable HTTP MCP 可按时间查询，并通过 SSE 持续输出新日志', async () => {
        sharedCache.push({
            time: '2026-12-23T08:00:00.000Z',
            source: 'frontend',
            level: 'error',
            message: 'console error'
        });
        sharedCache.push({
            time: '2026-12-23T09:00:00.000Z',
            source: 'backend',
            level: 'log',
            message: 'later'
        });

        client = new Client({name: 'test', version: '1.0.0'});
        transport = new StreamableHTTPClientTransport(new URL(`${origin}${MCP_PATH}`));
        await client.connect(transport);

        const listed = await client.listTools();
        expect(listed.tools.map(tool => tool.name)).to.include.members(['get_logs', 'watch_logs']);

        const queried = await client.callTool({
            name: 'get_logs',
            arguments: {
                since: '2026-12-23T08:00:00.000Z',
                until: '2026-12-23T08:30:00.000Z',
                source: 'frontend',
                level: 'error'
            }
        });
        const logs = JSON.parse(queried.content[0].text).logs;
        expect(logs).to.have.length(1);
        expect(logs[0].message).to.equal('console error');

        sharedCache.push({
            time: '2026-12-23T08:05:00.000Z',
            source: 'frontend',
            level: 'error',
            message: 'console error'
        });
        const duplicated = await client.callTool({
            name: 'get_logs',
            arguments: {source: 'frontend', level: 'error'}
        });
        expect(JSON.parse(duplicated.content[0].text).logs).to.have.length(2);
        const deduped = await client.callTool({
            name: 'get_logs',
            arguments: {source: 'frontend', level: 'error', dedupe: true}
        });
        const uniqueLogs = JSON.parse(deduped.content[0].text).logs;
        expect(uniqueLogs).to.have.length(1);
        expect(uniqueLogs[0].time).to.equal('2026-12-23T08:05:00.000Z');
        expect(uniqueLogs[0].message).to.equal('console error');

        const streamed = [];
        client.setNotificationHandler('notifications/message', notification => {
            streamed.push(notification.params);
        });
        const controller = new AbortController();
        const watching = client.callTool({
            name: 'watch_logs',
            arguments: {source: 'frontend', level: 'error'}
        }, {signal: controller.signal});

        await new Promise(resolve => setTimeout(resolve, 50));
        sharedCache.push({
            time: '2026-12-23T08:10:00.000Z',
            source: 'frontend',
            level: 'error',
            message: 'live error'
        });

        const started = Date.now();
        while (!streamed.some(item => item.data && item.data.message === 'live error') && Date.now() - started < 3000) {
            await new Promise(resolve => setTimeout(resolve, 50));
        }
        expect(streamed.some(item => item.data && item.data.message === 'live error')).to.equal(true);

        controller.abort();
        await watching.catch(() => {});
    });

    it('CracoRemoteComponentsPlugin 已注册日志插件', () => {
        const cracoConfig = {plugins: []};
        remoteComponentsPlugin.overrideCracoConfig({cracoConfig, pluginOptions: {}});
        expect(cracoConfig.plugins.some(item => item.plugin === plugin)).to.equal(true);
    });
});
