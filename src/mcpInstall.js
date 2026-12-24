export const MCP_SERVER_NAME = 'modules-dev';
export const MCP_PATH = '/modules-dev-mcp';

export const buildMcpServerName = projectName => {
    const suffix = String(projectName || '')
        .trim()
        .replace(/[^A-Za-z0-9._-]+/g, '-')
        .replace(/^-+|-+$/g, '');
    return suffix ? `${MCP_SERVER_NAME}-${suffix}` : MCP_SERVER_NAME;
};

export const buildDevMcpUrl = origin => {
    const base = String(origin || '').replace(/\/+$/, '');
    return `${base}${MCP_PATH}`;
};

const json = value => JSON.stringify(value, null, 2);

export const buildCursorMcpConfig = mcpUrl => ({
    url: mcpUrl
});

export const buildCursorMcpJson = (mcpUrl, serverName = MCP_SERVER_NAME) => json({
    mcpServers: {
        [serverName]: buildCursorMcpConfig(mcpUrl)
    }
});

export const buildCursorInstallHref = (mcpUrl, serverName = MCP_SERVER_NAME) => {
    const config = JSON.stringify(buildCursorMcpConfig(mcpUrl));
    const encoded = typeof btoa === 'function' ? btoa(config) : Buffer.from(config).toString('base64');
    return `cursor://anysphere.cursor-deeplink/mcp/install?name=${encodeURIComponent(serverName)}&config=${encodeURIComponent(encoded)}`;
};

export const getDevMcpClients = (mcpUrl, serverName = MCP_SERVER_NAME) => {
    const name = serverName || MCP_SERVER_NAME;
    return [
        {
            key: 'cursor',
            label: 'Cursor',
            type: 'file',
            path: '~/.cursor/mcp.json（项目级：<项目>/.cursor/mcp.json）',
            content: json({mcpServers: {[name]: {url: mcpUrl}}})
        },
        {
            key: 'workbuddy',
            label: 'WorkBuddy',
            type: 'file',
            path: '~/.workbuddy/mcp.json（合并 mcpServers；或在 WorkBuddy「连接器 → 自定义连接器 → 配置 MCP」中粘贴）\n保存后需在自定义连接器中点击「信任」并「启用」，状态变绿即连接成功',
            content: json({mcpServers: {[name]: {type: 'http', url: mcpUrl}}})
        },
        {
            key: 'claude-code',
            label: 'Claude Code',
            type: 'command',
            content: `claude mcp add --transport http ${name} ${mcpUrl}`
        },
        {
            key: 'claude-desktop',
            label: 'Claude Desktop',
            type: 'file',
            path: 'macOS: ~/Library/Application Support/Claude/claude_desktop_config.json\nWindows: %APPDATA%\\Claude\\claude_desktop_config.json（需已安装 Node.js）',
            content: json({
                mcpServers: {
                    [name]: {
                        command: 'npx',
                        args: ['-y', 'mcp-remote', mcpUrl]
                    }
                }
            })
        },
        {
            key: 'vscode',
            label: 'VS Code (GitHub Copilot)',
            type: 'file',
            path: '<项目>/.vscode/mcp.json（或命令面板执行 “MCP: Open User Configuration”）',
            content: json({servers: {[name]: {type: 'http', url: mcpUrl}}})
        },
        {
            key: 'windsurf',
            label: 'Windsurf',
            type: 'file',
            path: '~/.codeium/windsurf/mcp_config.json',
            content: json({mcpServers: {[name]: {serverUrl: mcpUrl}}})
        },
        {
            key: 'cline',
            label: 'Cline / Roo Code',
            type: 'file',
            path: 'Cline 面板 → MCP Servers → Configure → cline_mcp_settings.json',
            content: json({mcpServers: {[name]: {type: 'streamableHttp', url: mcpUrl}}})
        },
        {
            key: 'codex',
            label: 'Codex CLI',
            type: 'file',
            path: '~/.codex/config.toml',
            content: `[mcp_servers."${name}"]\nurl = "${mcpUrl}"`
        },
        {
            key: 'gemini-cli',
            label: 'Gemini CLI',
            type: 'file',
            path: '~/.gemini/settings.json',
            content: json({mcpServers: {[name]: {httpUrl: mcpUrl}}})
        },
        {
            key: 'generic',
            label: 'Trae / 其他支持远程 MCP 的客户端',
            type: 'file',
            path: 'Trae：设置 → MCP → 手动添加；其他客户端请在其 MCP 配置中添加',
            content: json({mcpServers: {[name]: {url: mcpUrl}}})
        }
    ];
};
