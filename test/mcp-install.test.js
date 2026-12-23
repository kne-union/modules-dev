const path = require('path');
const {pathToFileURL} = require('url');
const {expect} = require('chai');

describe('dev MCP install guide', () => {
    let helpers;

    before(async () => {
        helpers = await import(pathToFileURL(path.join(__dirname, '../src/mcpInstall.js')).href);
    });

    it('用当前 origin 拼出绝对 MCP 地址，并生成 Cursor 安装链接', () => {
        const url = helpers.buildDevMcpUrl('http://localhost:3040/');
        expect(url).to.equal('http://localhost:3040/modules-dev-mcp');
        expect(JSON.parse(helpers.buildCursorMcpJson(url))).to.deep.equal({
            mcpServers: {
                'modules-dev': {url}
            }
        });
        const href = helpers.buildCursorInstallHref(url);
        expect(href.startsWith('cursor://anysphere.cursor-deeplink/mcp/install?name=modules-dev&config=')).to.equal(true);
        const config = decodeURIComponent(href.split('config=')[1]);
        expect(JSON.parse(Buffer.from(config, 'base64').toString())).to.deep.equal({url});
    });

    it('按常见 AI 客户端给出不含令牌的远程 MCP 配置', () => {
        const url = 'http://localhost:3040/modules-dev-mcp';
        const clients = helpers.getDevMcpClients(url);
        expect(clients.map(item => item.key)).to.deep.equal([
            'cursor', 'workbuddy', 'claude-code', 'claude-desktop', 'vscode',
            'windsurf', 'cline', 'codex', 'gemini-cli', 'generic'
        ]);
        expect(clients.every(item => item.content.includes(url) && !item.content.includes('Authorization'))).to.equal(true);
        expect(JSON.parse(clients.find(item => item.key === 'vscode').content)).to.deep.equal({
            servers: {'modules-dev': {type: 'http', url}}
        });
        expect(clients.find(item => item.key === 'claude-code').content).to.equal(`claude mcp add --transport http modules-dev ${url}`);
    });
});
