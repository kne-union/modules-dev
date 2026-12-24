const path = require('path');
const {pathToFileURL} = require('url');
const {expect} = require('chai');

describe('request detail helpers', () => {
    const origin = 'http://localhost:3050';
    let helpers;

    before(async () => {
        helpers = await import(pathToFileURL(path.join(__dirname, '../src/requestDetail.js')).href);
    });

    it('拆出路径和解码后的查询参数', () => {
        expect(helpers.splitRequestUrl('/api/list?perPage=20&filter%5Bstatus%5D=open', origin)).to.deep.equal({
            path: '/api/list',
            query: [{name: 'perPage', value: '20'}, {name: 'filter[status]', value: 'open'}]
        });
        expect(helpers.splitRequestUrl('https://a.com/x', origin).path).to.equal('https://a.com/x');
    });

    it('正文记录不完整时不允许重放', () => {
        const json = {'Content-Type': 'application/json'};
        expect(helpers.replayBlockedReason({method: 'GET', url: '/a', body: ''})).to.equal('');
        expect(helpers.replayBlockedReason({method: 'POST', url: '/a', headers: json, body: '{}'})).to.equal('');
        expect(helpers.replayBlockedReason({method: 'POST', url: '/a', headers: json, body: '{', truncated: true})).to.not.equal('');
        expect(helpers.replayBlockedReason({method: 'POST', url: '/a', headers: {}, body: 'file=<file a.png>'})).to.not.equal('');
    });

    it('重放换用当前 token，但不发给其他域名', () => {
        const request = {method: 'post', url: '/api/a', headers: {authorization: 'Bearer old', 'x-id': '1'}, body: '{}'};
        const replay = helpers.buildReplay(request, {origin, page: '/jobs', accessToken: 'new'});
        expect(replay.url).to.equal(`${origin}/api/a`);
        expect(replay.options.method).to.equal('POST');
        expect(replay.options.body).to.equal('{}');
        expect(replay.options.headers).to.deep.equal({authorization: 'Bearer new', 'x-id': '1'});
        const external = helpers.buildReplay(Object.assign({}, request, {url: 'https://a.com/x'}), {origin, accessToken: 'new'});
        expect(external.options.headers.authorization).to.equal('Bearer old');
        expect(external.options.credentials).to.equal('same-origin');
    });

    it('只保留请求对应的那一条接口', () => {
        const doc = {
            openapi: '3.0.3',
            servers: [{url: '/api/v1'}],
            components: {schemas: {}},
            paths: {
                '/users/{id}': {parameters: [], get: {summary: 'detail'}, delete: {summary: 'remove'}},
                '/users/me': {get: {summary: 'me'}},
                '/api/v1/full/': {get: {summary: 'full'}}
            }
        };
        const pick = (method, url) => helpers.pickOperationDoc(doc, {method, url, origin});
        expect(pick('GET', '/api/v1/users/7?x=1').paths).to.deep.equal({'/users/{id}': {parameters: [], get: {summary: 'detail'}}});
        expect(Object.keys(pick('GET', '/api/v1/users/me').paths)).to.deep.equal(['/users/me']);
        expect(Object.keys(pick('GET', '/api/v1/full').paths)).to.deep.equal(['/api/v1/full/']);
        expect(pick('GET', '/api/v1/users/7').components).to.equal(doc.components);
        expect(pick('POST', '/api/v1/users/7')).to.equal(null);
        expect(pick('GET', 'https://a.com/users/7')).to.equal(null);
    });
});
