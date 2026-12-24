import React, {useEffect, useState} from 'react';
import {useLocation, useNavigate} from 'react-router-dom';
import {Button, Result} from 'antd';
import {compileErrorSummary, errorFirstLine, runtimeErrorSummary} from './devErrorSummary';
import style from './dev-error.module.scss';

const LOGS_URL = '/modules-dev-logs';

export const DevErrorBar = ({terminalPath}) => {
    const navigate = useNavigate();
    const [compileText, setCompileText] = useState('');
    const [runtimeText, setRuntimeText] = useState('');
    const [runtimeAt, setRuntimeAt] = useState(0);

    useEffect(() => {
        let cancelled = false;
        let timer = 0;
        const load = () => {
            fetch(LOGS_URL).then(res => res.json()).then(payload => {
                if (cancelled) {
                    return;
                }
                const logs = Array.isArray(payload && payload.logs) ? payload.logs : [];
                const nextCompileText = compileErrorSummary(logs);
                setCompileText(nextCompileText);
                const endedAt = payload && payload.lastCompile && Date.parse(payload.lastCompile.endedAt);
                if (endedAt && runtimeAt && endedAt >= runtimeAt && !nextCompileText) {
                    setRuntimeText('');
                    setRuntimeAt(0);
                }
                timer = setTimeout(load, payload && payload.compileProgress && payload.compileProgress.running ? 250 : 1000);
            }).catch(() => {
                if (!cancelled) {
                    timer = setTimeout(load, 1000);
                }
            });
        };
        load();
        return () => {
            cancelled = true;
            clearTimeout(timer);
        };
    }, [runtimeAt]);

    useEffect(() => {
        const remember = error => {
            const text = runtimeErrorSummary(error);
            if (!text) {
                return;
            }
            setRuntimeText(text);
            setRuntimeAt(Date.now());
        };
        const onError = event => remember(event.error || event.message);
        const onRejection = event => remember(event.reason);
        window.addEventListener('error', onError);
        window.addEventListener('unhandledrejection', onRejection);
        return () => {
            window.removeEventListener('error', onError);
            window.removeEventListener('unhandledrejection', onRejection);
        };
    }, []);

    const text = compileText || runtimeText;
    if (!text) {
        return null;
    }

    return <button type="button" className={style.bar} onClick={() => navigate(terminalPath)}>
        <span className={style.text}>{text}</span>
        <span className={style.action}>查看终端</span>
    </button>;
};

class BusinessErrorBoundaryInner extends React.Component {
    constructor(props) {
        super(props);
        this.state = {error: null};
    }

    static getDerivedStateFromError(error) {
        return {error};
    }

    componentDidUpdate(prevProps) {
        if (prevProps.resetKey !== this.props.resetKey && this.state.error) {
            this.setState({error: null});
        }
    }

    render() {
        if (!this.state.error) {
            return this.props.children;
        }
        return <Result
            status="error"
            title="页面渲染失败"
            subTitle={errorFirstLine(this.state.error.message)}
            extra={<Button type="primary" onClick={this.props.onOpenTerminal}>打开终端</Button>}
        />;
    }
}

export const BusinessErrorBoundary = ({children, terminalPath}) => {
    const navigate = useNavigate();
    const location = useLocation();
    return <BusinessErrorBoundaryInner
        resetKey={location.key}
        onOpenTerminal={() => navigate(terminalPath)}
    >{children}</BusinessErrorBoundaryInner>;
};
