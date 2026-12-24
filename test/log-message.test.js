const {expect} = require('chai');

describe('log inspector message parsing', () => {
    let parser;

    before(async () => {
        parser = await import('../src/logMessage.js');
    });

    it('拆出请求的方法、地址、状态码、耗时和页面', () => {
        expect(parser.parseRequestMessage('GET /api/jobs?perPage=20 200 304ms @ /tenant/ta/jobs')).to.deep.equal({
            method: 'GET', url: '/api/jobs?perPage=20', status: '200', duration: '304ms', error: '', page: '/tenant/ta/jobs'
        });
        const failed = parser.parseRequestMessage('POST /api/jobs ERR 12ms Failed to fetch @ /jobs');
        expect(failed.status).to.equal('ERR');
        expect(failed.error).to.equal('Failed to fetch');
    });

    it('拆出操作类型、控件和页面', () => {
        expect(parser.parseActionMessage('click button#save"保存 @ 1" @ /form')).to.deep.equal({
            type: 'click', label: '点击', target: 'button#save"保存 @ 1"', page: '/form'
        });
        expect(parser.parseActionMessage('navigate /tenant/ta/jobs').target).to.equal('/tenant/ta/jobs');
    });

    it('格式不认识时保留原文', () => {
        expect(parser.parseRequestMessage('probe').url).to.equal('probe');
        expect(parser.parseActionMessage('probe').target).to.equal('probe');
        expect(parser.formatBody('{"a":1}')).to.equal('{\n  "a": 1\n}');
        expect(parser.formatBody('<html>')).to.equal('<html>');
    });

    it('从操作详情整理出控件名称和关键信息', () => {
        const checkbox = parser.describeAction({
            type: 'change',
            page: '/jobs',
            title: '职位',
            value: 'checked',
            target: {tag: 'input', type: 'checkbox', ariaLabel: '包含在 AI 面试中', selector: 'input[aria-label="包含在 AI 面试中"]'}
        });
        expect(checkbox.name).to.equal('包含在 AI 面试中');
        expect(checkbox.facts).to.deep.equal([
            {label: '值', text: '已勾选'},
            {label: '元素', text: 'input[aria-label="包含在 AI 面试中"]', code: true},
            {label: '页面', text: '/jobs', note: '职位'}
        ]);
        expect(parser.describeAction({type: 'change', target: {tag: 'input', name: 'email'}}).facts[0].text).to.equal('（空）');
        expect(parser.describeAction({type: 'click', target: {tag: 'div'}}).name).to.equal('<div>');
        expect(parser.describeAction({type: 'navigate', page: '/a'}).name).to.equal('/a');
    });
});
