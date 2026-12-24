const fs = require('fs');
const path = require('path');
const {spawnSync} = require('child_process');
const {expect} = require('chai');
const {writeRequestDetail, writeActionDetail, readRequestDetail, detailIdFromPath, clearDetailDirs, clearStaleDetailDirs, cacheDir} = require('../lib/dev-log-request-store');

describe('request detail cache files', () => {
    it('把请求详情写成缓存文件，并按文件名读回', () => {
        const file = writeRequestDetail({
            request: {headers: {authorization: 'Bearer test'}, body: '{"id":1}'},
            response: {status: 200, body: '{"ok":true}'}
        });
        expect(file).to.match(/modules-dev-requests[/\\]\d+[/\\][a-z0-9-]+\.json$/i);
        const id = detailIdFromPath(file);
        const detail = readRequestDetail(id);
        expect(detail.request.headers.authorization).to.equal('Bearer test');
        expect(detail.request.body).to.equal('{"id":1}');
        expect(detail.response.body).to.equal('{"ok":true}');
        expect(() => readRequestDetail('../secret')).to.throw(/Invalid request detail/);
        fs.unlinkSync(file);
    });

    it('操作详情写到单独的缓存目录，仍可按文件名读回', () => {
        const file = writeActionDetail({
            type: 'click',
            target: {id: 'save', text: '保存'}
        });
        expect(file).to.match(/modules-dev-actions[/\\]\d+[/\\][a-z0-9-]+\.json$/i);
        const detail = readRequestDetail(detailIdFromPath(file));
        expect(detail.target.text).to.equal('保存');
        fs.unlinkSync(file);
    });

    it('关闭前清掉操作和请求缓存文件', () => {
        const requestFile = writeRequestDetail({request: {body: 'a'}});
        const actionFile = writeActionDetail({type: 'click'});
        clearDetailDirs();
        expect(fs.existsSync(requestFile)).to.equal(false);
        expect(fs.existsSync(actionFile)).to.equal(false);
        expect(fs.existsSync(cacheDir('modules-dev-requests'))).to.equal(false);
        expect(fs.existsSync(cacheDir('modules-dev-actions'))).to.equal(false);
    });

    it('启动清理只删已退出进程的文件，不动仍在运行的服务', () => {
        const root = path.dirname(cacheDir());
        const exited = path.join(root, String(spawnSync(process.execPath, ['-e', '']).pid));
        const running = path.join(root, String(process.ppid));
        fs.mkdirSync(exited, {recursive: true});
        fs.mkdirSync(running, {recursive: true});
        clearStaleDetailDirs();
        expect(fs.existsSync(exited)).to.equal(false);
        expect(fs.existsSync(running)).to.equal(true);
        fs.rmdirSync(running);
    });
});
