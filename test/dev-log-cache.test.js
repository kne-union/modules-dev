const {expect} = require('chai');
const {createLogCache, parseTime} = require('../lib/dev-log-cache');

describe('dev log cache', () => {
    it('超过上限时丢掉最旧记录', () => {
        const cache = createLogCache(3);
        cache.push({time: '2026-12-23T08:00:00.000Z', source: 'frontend', level: 'log', message: 'a'});
        cache.push({time: '2026-12-23T08:00:01.000Z', source: 'frontend', level: 'log', message: 'b'});
        cache.push({time: '2026-12-23T08:00:02.000Z', source: 'frontend', level: 'log', message: 'c'});
        cache.push({time: '2026-12-23T08:00:03.000Z', source: 'frontend', level: 'log', message: 'd'});
        expect(cache.size()).to.equal(3);
        expect(cache.query().map(item => item.message)).to.deep.equal(['b', 'c', 'd']);
    });

    it('按 since / until 闭区间查询，并支持只传一侧', () => {
        const cache = createLogCache(10);
        cache.push({time: '2026-12-23T08:00:00.000Z', source: 'frontend', level: 'log', message: 'a'});
        cache.push({time: '2026-12-23T08:00:01.000Z', source: 'backend', level: 'warn', message: 'b'});
        cache.push({time: '2026-12-23T08:00:02.000Z', source: 'compiler', level: 'error', message: 'c'});
        expect(cache.query({
            since: '2026-12-23T08:00:01.000Z',
            until: '2026-12-23T08:00:02.000Z'
        }).map(item => item.message)).to.deep.equal(['b', 'c']);
        expect(cache.query({since: Date.parse('2026-12-23T08:00:02.000Z')}).map(item => item.message)).to.deep.equal(['c']);
        expect(cache.query({until: '2026-12-23T08:00:00.000Z'}).map(item => item.message)).to.deep.equal(['a']);
        expect(cache.query({source: 'backend', level: 'warn'}).map(item => item.message)).to.deep.equal(['b']);
        cache.push({time: '2026-12-23T08:00:03.000Z', source: 'action', level: 'log', message: 'click button'});
        expect(cache.query({source: 'action'}).map(item => item.message)).to.deep.equal(['click button']);
        cache.push({
            time: '2026-12-23T08:00:04.000Z',
            source: 'request',
            level: 'warn',
            message: 'GET /api/jobs 404 12ms',
            detail: '/tmp/modules-dev-requests/abc.json'
        });
        expect(cache.query({source: 'request'})[0].detail).to.equal('/tmp/modules-dev-requests/abc.json');
    });

    it('可以只清掉操作日志和请求日志', () => {
        const cache = createLogCache(10);
        cache.push({time: '2026-12-23T08:00:00.000Z', source: 'frontend', level: 'log', message: 'keep'});
        cache.push({time: '2026-12-23T08:00:01.000Z', source: 'action', level: 'log', message: 'click'});
        cache.push({time: '2026-12-23T08:00:02.000Z', source: 'request', level: 'log', message: 'GET /api'});
        cache.clearSources(['action', 'request']);
        expect(cache.query().map(item => item.message)).to.deep.equal(['keep']);
    });

    it('非法时间参数直接报错', () => {
        expect(() => parseTime('not-a-time', 'since')).to.throw(/Invalid since/);
        const cache = createLogCache(2);
        expect(() => cache.query({since: 'yesterday'})).to.throw(/Invalid since/);
    });
});
