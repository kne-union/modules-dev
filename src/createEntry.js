import React, {useEffect, useState} from 'react';
import {Navigate, Route, Routes, useLocation, useNavigate, Outlet} from 'react-router-dom';
import {createWithRemoteLoader} from '@kne/remote-loader';
import ensureSlash from '@kne/ensure-slash';
import {Result, FloatButton} from 'antd';
import Example from './Example';
import ExamplePage, {ExampleContent} from './ExamplePage';
import ApiDoc from './ApiDoc';
import Terminal from './Terminal';
import entryIcon from './entry-icon.svg';
import entryButtonStyle from './entry-button.module.scss';
import get from 'lodash/get';
import {hasCustomApiDocPath, loadOpenApiDoc, resolveApiDocOption} from './openApiDoc';
import {BusinessErrorBoundary, DevErrorBar} from './devError';

const ModulesIsEmpty = ({readme, baseUrl}) => {
    const location = useLocation();
    if (readme && Object.keys(readme).length > 0 && ensureSlash(location.pathname, true) === baseUrl) {
        return <Navigate to={`${baseUrl}${Object.keys(readme)[0]}`}/>;
    }
    if (readme && Object.keys(readme).length > 0) {
        return <Outlet/>
    }
    return <Result
        status="404"
        title="没有检测到业务组件"
        subTitle="您可以通过 modules-dev create 命令创建组件，如果已经有组件请检查环境变量 MODULES_DEV_BASE_DIR和MODULES_DEV_ALIAS_NAME 是否设置正确"
    />
};

const EntryButton = () => {
    const navigate = useNavigate();
    return <FloatButton
        className={entryButtonStyle.entry}
        icon={<img src={entryIcon} alt="" className={entryButtonStyle.icon}/>}
        onClick={() => {
            navigate('/modules-dev-components');
        }}
    />;
};

const MainLayout = createWithRemoteLoader({
    modules: ["components-core:Global", "components-core:Layout"]
})(({remoteModules, paths, preset, navigation, ...props}) => {
    const [Global, Layout] = remoteModules;
    return <Global {...props} preset={preset}><Layout navigation={{
        showIndex: false, list: paths, ...navigation
    }}><Outlet/></Layout></Global>;
});

const ExampleRoutes = ({
                           preset, themeToken, projectName, baseUrl = '', paths = [{
        key: 'index', path: '/', title: '首页'
    }, {
        key: 'components', path: `${baseUrl}/components`, title: '组件'
    }], readme, pageProps, children, ...props
                       }) => {
    const componentsPath = paths.find((item) => item.key === 'components');
    const componentsBaseUrl = ensureSlash(get(componentsPath, 'path', '/'), true);
    const baseUrlPrefix = new RegExp(`^${ensureSlash(baseUrl,true)}`);
    const toRoutePath = (path) => ensureSlash(ensureSlash(path, true).replace(baseUrlPrefix, ''));
    const componentsRoutePath = toRoutePath(componentsBaseUrl);
    const pagePaths = paths.filter((item) => item.key !== 'components' && item.element);
    return <Routes>
        <Route element={<MainLayout paths={paths.map(({element, ...item}) => item)} preset={preset}
                                    themeToken={themeToken} {...props}/>}>
            {componentsPath && <Route path={componentsRoutePath}
                                      element={<ModulesIsEmpty baseUrl={componentsBaseUrl} readme={readme}/>}>
                <Route path=":id"
                       element={<Example baseUrl={componentsBaseUrl} readme={readme} pageProps={pageProps}/>}/>
                <Route path=":id/*"
                       element={<Example baseUrl={componentsBaseUrl} readme={readme} pageProps={pageProps}/>}/>
            </Route>}
            {pagePaths.map((item) => <Route key={item.key} path={`${toRoutePath(item.path)}/*`}
                                            element={item.element}/>)}
        </Route>
        <Route path='*' element={children}/>
    </Routes>
};


const createEntry = (WrappedComponents, options = {}) => (({
                                                 remoteModules,
                                                 preset,
                                                 globalPreset,
                                                 projectName,
                                                 themeToken,
                                                 pageProps,
                                                 baseUrl = '',
                                                 ...props
                                             }) => {
    const [readme, setReadme] = useState({});
    const [apiDocAvailable, setApiDocAvailable] = useState(false);
    const runtimePreset = preset || globalPreset;
    const apiDocOption = resolveApiDocOption(options.apiDoc);
    const customApiDoc = hasCustomApiDocPath(options.paths);
    useEffect(() => {
        import('readme').then((module) => {
            setReadme(module.__esModule === true ? module.default : module);
        });
    }, []);
    useEffect(() => {
        if (!apiDocOption || customApiDoc) {
            setApiDocAvailable(false);
            return undefined;
        }
        let cancelled = false;
        loadOpenApiDoc(runtimePreset, apiDocOption.url).then(result => {
            if (!cancelled) {
                setApiDocAvailable(!!result.available);
            }
        });
        return () => {
            cancelled = true;
        };
    }, [runtimePreset, apiDocOption && apiDocOption.url, customApiDoc]);
    const builtinApiDocPath = apiDocAvailable && apiDocOption ? [{
        key: 'apis',
        path: `${baseUrl}/modules-dev-apis`,
        title: '接口',
        element: <ApiDoc {...props} preset={runtimePreset} globalPreset={globalPreset} apiDocUrl={apiDocOption.url}/>
    }] : [];
    const terminalPath = `${baseUrl}/modules-dev-terminal`;
    const builtinTerminalPath = [{
        key: 'terminal',
        path: terminalPath,
        title: '终端',
        element: <Terminal preset={runtimePreset} apiDocUrl={builtinApiDocPath.length ? apiDocOption.url : ''}/>
    }];
    return <>
        {Object.keys(readme).length > 0 ? <>
            <DevErrorBar terminalPath={terminalPath}/>
            <ExampleRoutes preset={preset} baseUrl={baseUrl} projectName={projectName} readme={readme}
                           pageProps={pageProps}
                           paths={[{
                               key: 'index', path: '/', title: '首页'
                           }, {
                               key: 'components', path: `${baseUrl}/modules-dev-components`, title: '组件'
                           }, ...builtinApiDocPath, ...builtinTerminalPath, ...(options.paths || []).map(({component: Component, path, ...item}) => Object.assign({}, item, {
                               path: `${baseUrl}${path}`
                           }, Component ? {element: <Component {...props} globalPreset={globalPreset}/>} : null))]}
                           themeToken={themeToken}>
                <BusinessErrorBoundary terminalPath={terminalPath}>
                    <WrappedComponents {...props} globalPreset={globalPreset}/><EntryButton/>
                </BusinessErrorBoundary>
            </ExampleRoutes>
        </> : <WrappedComponents {...props} globalPreset={globalPreset}/>}
    </>;
});
createEntry.Example = Example;
createEntry.ExampleRoutes = ExampleRoutes;
createEntry.ExamplePage = ExamplePage;
createEntry.ExampleContent = ExampleContent;

export default createEntry;
