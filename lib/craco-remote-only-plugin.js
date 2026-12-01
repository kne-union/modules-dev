const path = require('path');

// 精简产物不需要 index.html，移除后 index.html 相关的包装插件也不会再生效。
const HTML_PLUGIN_NAMES = ['HtmlWebpackPlugin', 'InlineChunkHtmlPlugin', 'InterpolateHtmlPlugin'];

module.exports = {
    overrideWebpackConfig: ({webpackConfig}) => {
        webpackConfig.entry = path.resolve(__dirname, 'remote-entry.js');
        webpackConfig.plugins = webpackConfig.plugins.filter((plugin) => {
            return !plugin || !HTML_PLUGIN_NAMES.includes(plugin.constructor.name);
        });
        return webpackConfig;
    }
};
