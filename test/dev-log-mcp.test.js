const http = require('http');
const {expect} = require('chai');
const {Client, StreamableHTTPClientTransport} = require('@modelcontextprotocol/client');
const {sharedCache} = require('../lib/dev-log-cache');
const {MCP_PATH, queryLogs} = require('../lib/dev-log-mcp');
const switchStore = require('../lib/dev-log-switches');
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

    it('POST 操作日志和请求日志保留来源，其它来源仍记为 frontend', async () => {
        const posted = await fetch(`${origin}/modules-dev-logs`, {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
                logs: [{
                    time: '2026-12-23T08:00:00.000Z',
                    source: 'action',
                    message: 'click button "保存" @ /form',
                    detail: {
                        type: 'click',
                        page: '/form',
                        target: {tag: 'button', id: 'save', text: '保存'}
                    }
                }, {
                    time: '2026-12-23T08:00:01.000Z',
                    source: 'request',
                    level: 'warn',
                    message: 'GET /api/jobs 404 18ms @ /jobs',
                    detail: {
                        request: {method: 'GET', url: '/api/jobs', headers: {'x-token': 'abc'}, body: ''},
                        response: {status: 404, headers: {}, body: '{"error":"missing"}'}
                    }
                }, {
                    time: '2026-12-23T08:00:02.000Z',
                    source: 'backend',
                    message: 'should stay frontend'
                }]
            })
        });
        expect(posted.status).to.equal(200);
        const actionPayload = await (await fetch(`${origin}/modules-dev-logs?source=action`)).json();
        expect(actionPayload.logs).to.have.length(1);
        expect(actionPayload.logs[0].source).to.equal('action');
        expect(actionPayload.logs[0].message).to.equal('click button "保存" @ /form');
        expect(actionPayload.logs[0].detail).to.be.a('string');
        const actionDetailId = actionPayload.logs[0].detail.split(/[/\\]/).pop().replace(/\.json$/, '');
        const actionDetail = await (await fetch(`${origin}/modules-dev-logs?detail=${actionDetailId}`)).json();
        expect(actionDetail.target.id).to.equal('save');
        expect(actionDetail.target.text).to.equal('保存');
        const requestPayload = await (await fetch(`${origin}/modules-dev-logs?source=request`)).json();
        expect(requestPayload.logs).to.have.length(1);
        expect(requestPayload.logs[0].source).to.equal('request');
        expect(requestPayload.logs[0].message).to.equal('GET /api/jobs 404 18ms @ /jobs');
        expect(requestPayload.logs[0].detail).to.be.a('string');
        const detailId = requestPayload.logs[0].detail.split(/[/\\]/).pop().replace(/\.json$/, '');
        const detailPayload = await (await fetch(`${origin}/modules-dev-logs?detail=${detailId}`)).json();
        expect(detailPayload.request.headers['x-token']).to.equal('abc');
        expect(detailPayload.response.body).to.equal('{"error":"missing"}');
        const frontendPayload = await (await fetch(`${origin}/modules-dev-logs?source=frontend`)).json();
        expect(frontendPayload.logs.map(item => item.message)).to.deep.equal(['should stay frontend']);
    });

    it('日志开关由开发服务保存，并随采集脚本下发', async () => {
        const saved = switchStore.readSwitches();
        const post = switches => fetch(`${origin}/modules-dev-logs`, {
            method: 'POST',
            body: JSON.stringify({switches})
        }).then(res => res.json());
        try {
            expect((await post({action: true, request: false})).switches).to.deep.equal({action: true, request: false});
            expect((await post({request: true, other: true})).switches).to.deep.equal({action: true, request: true});
            const polled = await (await fetch(`${origin}/modules-dev-logs?switches=1`)).json();
            expect(polled).to.deep.equal({switches: {action: true, request: true}});
            let script = '';
            plugin.collectorMiddleware({method: 'GET', url: plugin.COLLECTOR_PATH}, {
                setHeader() {},
                end: text => {
                    script = text;
                }
            });
            expect(script.split('\n')[0]).to.equal('window.__MODULES_DEV_LOG_SWITCHES__ = {"action":true,"request":true};');
        } finally {
            switchStore.updateSwitches(saved);
        }
    });

    it('按浏览器和窗口标识区分日志，去重不合并不同窗口', () => {
        const push = (source, windowId) => sharedCache.push({source, message: 'same', clientId: 'browser-a', windowId});
        push('frontend', 'win-1');
        push('request', 'win-1');
        push('action', 'win-1');
        push('frontend', 'win-2');
        push('frontend', 'win-2');
        expect(queryLogs(sharedCache, {windowId: 'win-1'}).map(item => item.source)).to.have.members(['frontend', 'request', 'action']);
        expect(queryLogs(sharedCache, {clientId: 'browser-a'})).to.have.length(5);
        expect(queryLogs(sharedCache, {clientId: 'browser-b'})).to.have.length(0);
        expect(queryLogs(sharedCache, {source: 'frontend', dedupe: true}).map(item => item.windowId)).to.have.members(['win-1', 'win-2']);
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
            time: '2026-12-23T08:06:00.000Z',
            source: 'action',
            level: 'log',
            message: 'click button "保存" @ /form'
        });
        const actions = await client.callTool({
            name: 'get_logs',
            arguments: {source: 'action'}
        });
        expect(JSON.parse(actions.content[0].text).logs.map(item => item.message)).to.deep.equal(['click button "保存" @ /form']);

        sharedCache.push({
            time: '2026-12-23T08:07:00.000Z',
            source: 'request',
            level: 'log',
            message: 'GET /api/jobs 200 9ms @ /jobs'
        });
        const requests = await client.callTool({
            name: 'get_logs',
            arguments: {source: 'request'}
        });
        expect(JSON.parse(requests.content[0].text).logs.map(item => item.message)).to.deep.equal(['GET /api/jobs 200 9ms @ /jobs']);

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

    it('关闭前清掉操作日志、请求日志和详情文件', async () => {
        const posted = await fetch(`${origin}/modules-dev-logs`, {
            method: 'POST',
            headers: {'Content-Type': 'application/json'},
            body: JSON.stringify({
                logs: [{
                    time: '2026-12-23T08:00:00.000Z',
                    source: 'action',
                    message: 'click button',
                    detail: {type: 'click'}
                }, {
                    time: '2026-12-23T08:00:01.000Z',
                    source: 'frontend',
                    message: 'keep frontend'
                }]
            })
        });
        expect(posted.status).to.equal(200);
        const before = await (await fetch(`${origin}/modules-dev-logs?source=action`)).json();
        const detailFile = before.logs[0].detail;
        expect(detailFile).to.be.a('string');
        plugin.clearSessionLogs();
        expect(require('fs').existsSync(detailFile)).to.equal(false);
        const after = await (await fetch(`${origin}/modules-dev-logs`)).json();
        expect(after.logs.map(item => item.message)).to.deep.equal(['keep frontend']);
    });

    it('CracoRemoteComponentsPlugin 已注册日志插件', () => {
        const cracoConfig = {plugins: []};
        remoteComponentsPlugin.overrideCracoConfig({cracoConfig, pluginOptions: {}});
        expect(cracoConfig.plugins.some(item => item.plugin === plugin)).to.equal(true);
    });
});
