const path = require('path');
const {pathToFileURL} = require('url');
const {expect} = require('chai');

describe('open api doc helpers', () => {
    let helpers;

    before(async () => {
        helpers = await import(pathToFileURL(path.join(__dirname, '../src/openApiDoc.js')).href);
    });

    it('识别顶层和 data 包裹的 OpenAPI 文档', () => {
        const doc = {openapi: '3.0.3', info: {title: 'demo'}, paths: {}};
        expect(helpers.readOpenApiPayload(doc)).to.equal(doc);
        expect(helpers.readOpenApiPayload({code: 0, data: doc})).to.equal(doc);
        expect(helpers.readOpenApiPayload({swagger: '2.0', paths: {}}).swagger).to.equal('2.0');
        expect(helpers.readOpenApiPayload({code: 401, msg: '身份认证失败'})).to.equal(null);
    });

    it('apiDoc 选项可关闭或改地址', () => {
        expect(helpers.resolveApiDocOption()).to.deep.equal({url: '/open-api.json'});
        expect(helpers.resolveApiDocOption(false)).to.equal(null);
        expect(helpers.resolveApiDocOption('/api/v1/open-api.json')).to.deep.equal({url: '/api/v1/open-api.json'});
        expect(helpers.resolveApiDocOption({url: '/docs.json'})).to.deep.equal({url: '/docs.json'});
    });

    it('调用方已注册接口页时不再追加内置页', () => {
        expect(helpers.hasCustomApiDocPath([{key: 'apis', path: '/modules-dev-apis'}])).to.equal(true);
        expect(helpers.hasCustomApiDocPath([{key: 'docs', path: '/modules-dev-apis/'}])).to.equal(true);
        expect(helpers.hasCustomApiDocPath([{key: 'extra', path: '/other'}])).to.equal(false);
    });

    it('preset.ajax 返回文档时视为可用', async () => {
        const doc = {openapi: '3.1.0', paths: {'/health': {}}};
        const result = await helpers.loadOpenApiDoc({
            ajax: async () => ({data: doc, status: 200})
        }, '/open-api.json');
        expect(result.available).to.equal(true);
        expect(result.doc).to.equal(doc);
    });

    it('拿不到 OpenAPI 文档时不显示接口页', async () => {
        const result = await helpers.loadOpenApiDoc({
            ajax: async () => {
                const error = new Error('身份认证失败');
                error.status = 401;
                error.data = {code: 401, msg: '身份认证失败'};
                throw error;
            }
        }, '/open-api.json');
        expect(result.available).to.equal(false);
        expect(result.doc).to.equal(null);
    });

    it('没有文档接口时不显示接口页', async () => {
        const result = await helpers.loadOpenApiDoc({
            ajax: async () => ({data: {code: 404, msg: 'not found'}, status: 404})
        }, '/open-api.json');
        expect(result.available).to.equal(false);
        expect(result.doc).to.equal(null);
    });
});
