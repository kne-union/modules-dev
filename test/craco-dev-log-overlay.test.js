const {expect} = require('chai');
const plugin = require('../lib/craco-dev-log-plugin');

describe('craco-dev-log-plugin overlay', () => {
    it('关闭全屏错误层，并保留原有 client 配置', () => {
        const devServerConfig = {
            client: {
                overlay: {errors: true, warnings: false},
                webSocketURL: {port: 3050}
            }
        };
        plugin.overrideDevServerConfig({devServerConfig});
        expect(devServerConfig.client.overlay).to.deep.equal({
            errors: false,
            warnings: false,
            runtimeErrors: false
        });
        expect(devServerConfig.client.webSocketURL).to.deep.equal({port: 3050});
    });
});
