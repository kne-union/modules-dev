const path = require('path');
const { expect } = require('chai');
const plugin = require('../lib/craco-remote-only-plugin');
const remoteComponentsPlugin = require('../lib/craco-remote-components-plugin');

class HtmlWebpackPlugin {}
class InlineChunkHtmlPlugin {}
class InterpolateHtmlPlugin {}
class DefinePlugin {}

const createWebpackConfig = () => ({
    entry: '/app/src/index.js',
    plugins: [new HtmlWebpackPlugin(), new InlineChunkHtmlPlugin(), new InterpolateHtmlPlugin(), new DefinePlugin()]
});

describe('craco-remote-only-plugin：REMOTE_ONLY 精简构建', () => {
    const saved = process.env.REMOTE_ONLY;

    afterEach(() => {
        if (saved === undefined) {
            delete process.env.REMOTE_ONLY;
        } else {
            process.env.REMOTE_ONLY = saved;
        }
    });

    it('entry 指向内置 remote-entry，并移除 index.html 相关插件', () => {
        const result = plugin.overrideWebpackConfig({ webpackConfig: createWebpackConfig() });
        expect(result.entry).to.equal(path.resolve(__dirname, '../lib/remote-entry.js'));
        expect(result.plugins.map(item => item.constructor.name)).to.deep.equal(['DefinePlugin']);
    });

    it('REMOTE_ONLY=true 时 CracoRemoteComponentsPlugin 把它注册在插件链最后', () => {
        process.env.REMOTE_ONLY = 'true';
        const cracoConfig = { plugins: [] };
        remoteComponentsPlugin.overrideCracoConfig({ cracoConfig, pluginOptions: {} });
        expect(cracoConfig.plugins[cracoConfig.plugins.length - 1].plugin).to.equal(plugin);
    });

    it('未设置 REMOTE_ONLY 时不注册，构建行为与全量产物一致', () => {
        delete process.env.REMOTE_ONLY;
        const cracoConfig = { plugins: [] };
        remoteComponentsPlugin.overrideCracoConfig({ cracoConfig, pluginOptions: {} });
        expect(cracoConfig.plugins.some(item => item.plugin === plugin)).to.equal(false);
    });
});
