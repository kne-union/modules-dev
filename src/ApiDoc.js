import React, {useEffect, useMemo, useState} from 'react';
import {createWithRemoteLoader} from '@kne/remote-loader';
import {Result, Spin} from 'antd';
import {loadOpenApiDoc, readAccessToken} from './openApiDoc';
import {pickOperationDoc} from './requestDetail';
import style from './api-doc.module.scss';

const useOpenApi = (runtimePreset, apiDocUrl) => {
    const [state, setState] = useState({loading: true});

    useEffect(() => {
        let cancelled = false;
        Promise.all([
            loadOpenApiDoc(runtimePreset, apiDocUrl),
            readAccessToken(runtimePreset)
        ]).then(([result, accessToken]) => {
            if (cancelled) {
                return;
            }
            if (!result.doc) {
                setState({
                    loading: false,
                    error: result.error || new Error(`${apiDocUrl || '/open-api.json'} 没有返回 OpenAPI 文档`)
                });
                return;
            }
            setState({
                loading: false,
                doc: result.doc,
                envs: [{
                    id: 'local',
                    name: '当前环境',
                    baseUrl: window.location.origin,
                    headers: accessToken ? {Authorization: `Bearer ${accessToken}`} : {}
                }]
            });
        }).catch(error => {
            if (!cancelled) {
                setState({loading: false, error});
            }
        });
        return () => {
            cancelled = true;
        };
    }, [runtimePreset, apiDocUrl]);

    return state;
};

const ApiDoc = createWithRemoteLoader({
    modules: ['components-core:Layout@Page', 'components-thirdparty:PostCat@OpenApiView']
})(({remoteModules, preset, globalPreset, apiDocUrl}) => {
    const [Page, OpenApiView] = remoteModules;
    const runtimePreset = preset || globalPreset;
    const state = useOpenApi(runtimePreset, apiDocUrl);

    let content = <Spin style={{display: 'block', margin: '40px auto'}}/>;
    if (!state.loading && (state.error || !state.doc)) {
        content = <Result
            status="error"
            title="接口文档加载失败"
            subTitle={state.error ? state.error.message : `${apiDocUrl || '/open-api.json'} 没有返回 OpenAPI 文档`}
        />;
    } else if (!state.loading && state.doc) {
        content = <OpenApiView
            className={style.view}
            data={state.doc}
            envs={state.envs}
            stickyTop="calc(var(--nav-height) + var(--margin-width, 10px) + var(--padding-width, 16px))"
            apiActionsOpen={false}
            caseActionsOpen={false}
        />;
    }

    return <Page menu={null} className={style.page}>{content}</Page>;
});

// Shows only the operation that serves one recorded request.
export const ApiOperation = createWithRemoteLoader({
    modules: ['components-thirdparty:PostCat@OpenApiView']
})(({remoteModules, preset, apiDocUrl, method, url}) => {
    const [OpenApiView] = remoteModules;
    const state = useOpenApi(preset, apiDocUrl);
    const doc = useMemo(() => state.doc ? pickOperationDoc(state.doc, {
        method,
        url,
        origin: window.location.origin
    }) : null, [state.doc, method, url]);

    if (state.loading) {
        return <Spin style={{display: 'block', margin: '40px auto'}}/>;
    }
    if (state.error) {
        return <Result status="error" title="接口文档加载失败" subTitle={state.error.message}/>;
    }
    if (!doc) {
        return <Result status="info" title="接口文档里没有这个接口" subTitle={`${method} ${url}`}/>;
    }
    return <div className={style.operation}>
        <OpenApiView data={doc} envs={state.envs} apiActionsOpen={false} caseActionsOpen={false}/>
    </div>;
});

export default ApiDoc;
