window.__ModuleLoader__.load({
  id: 'dsh-3ufpsync-panel',
  factory(require) {
    const React = require('react');
    const h = React.createElement;
    const { useState, useEffect, useCallback, useRef } = React;

    const ROUTE = '/api/3ufpsync';
    const PANEL_ID = 'fairplay-sync';

    async function post(action, extra = {}) {
      const res = await fetch(ROUTE, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, ...extra }),
      });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }

    // ---- theme-aware helpers ----
    const cardStyle = {
      padding: '10px', borderRadius: '10px',
      border: '1px solid rgba(128,128,128,0.3)',
      background: 'rgba(128,128,128,0.06)',
    };
    const btn = (bg) => ({
      padding: '5px 10px', fontSize: '12px', color: '#fff',
      background: bg, border: 'none', borderRadius: '8px', cursor: 'pointer',
    });
    const hintStyle = { fontSize: '11px', opacity: 0.6, lineHeight: 1.5 };

    // ---- sidebar icon (host injects onClick / active) ----
    function FairPlaySyncPanelIcon(props) {
      const active = !!(props && props.active);
      return h('button', {
        onClick: props && props.onClick,
        title: 'FairPlay 同步安装',
        style: {
          display: 'flex', alignItems: 'center', justifyContent: 'center',
          width: '100%', height: '100%', padding: '0px', border: 'none',
          background: active ? 'rgba(128,128,128,0.18)' : 'transparent',
          color: 'inherit', cursor: 'pointer',
        },
      }, h('svg', { width: 20, height: 20, viewBox: '0 0 16 16', fill: 'currentColor' },
        h('path', { d: 'M8 1a7 7 0 1 0 0 14A7 7 0 0 0 8 1zm0 2.5a5.5 5.5 0 1 1 0 11 5.5 5.5 0 0 1 0-11zM6.5 8a1.5 1.5 0 1 1 3 0 1.5 1.5 0 0 1-3 0zm4 0a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0z' })
      ));
    }

    // ---- main panel ----
    function ThreeuFPSyncPanel() {
      const [devices, setDevices] = useState([]);
      const [selectedDevice, setSelectedDevice] = useState(null);
      const [ipas, setIpas] = useState([]);
      const [selectedIpa, setSelectedIpa] = useState(null);
      const [isRunning, setIsRunning] = useState(false);
      const [logs, setLogs] = useState([]);
      const [status, setStatus] = useState('idle');
      const [deviceInfo, setDeviceInfo] = useState(null);
      const [setupStatus, setSetupStatus] = useState(null);
      const [showSetup, setShowSetup] = useState(false);
      const [setupRunning, setSetupRunning] = useState(false);
      const logsEndRef = useRef(null);
      const fileInputRef = useRef(null);

      const addLog = useCallback((type, message) => {
        setLogs(prev => {
          const next = [...prev, `${new Date().toLocaleTimeString()}: ${message}`];
          return next.length > 100 ? next.slice(-100) : next;
        });
      }, []);

      useEffect(() => {
        if (logsEndRef.current) logsEndRef.current.scrollIntoView({ behavior: 'smooth' });
      }, [logs]);

      const checkSetupStatus = useCallback(async () => {
        try {
          const result = await post('getSetupStatus');
          if (result.success) {
            setSetupStatus(result);
            if (!result.python.available || !result.pymobiledevice3.available ||
                !result.requests.available || !result.usbmuxd.available) {
              setShowSetup(true);
            }
          }
        } catch (error) {
          addLog('error', '检查环境失败: ' + error.message);
        }
      }, [addLog]);

      const loadDevices = useCallback(async () => {
        try {
          const result = await post('listDevices');
          if (result.success) {
            setDevices(result.devices);
            if (result.devices.length && !selectedDevice) {
              setSelectedDevice(result.devices[0].udid);
              loadDeviceInfo(result.devices[0].udid);
            }
          } else {
            addLog('error', '获取设备失败: ' + (result.error || ''));
          }
        } catch (error) {
          addLog('error', '获取设备异常: ' + error.message);
        }
      }, [selectedDevice, addLog]);

      const loadDeviceInfo = useCallback(async (udid) => {
        try {
          const result = await post('getDeviceInfo', { udid });
          if (result.success) setDeviceInfo(result.info);
        } catch (error) {
          addLog('error', '获取设备信息异常: ' + error.message);
        }
      }, [addLog]);

      const loadIpas = useCallback(async () => {
        try {
          const result = await post('listAvailableIpas');
          if (result.success) {
            setIpas(result.ipas);
            if (result.ipas.length && !selectedIpa) setSelectedIpa(result.ipas[0].path);
          }
        } catch (error) {
          addLog('error', '获取 IPA 异常: ' + error.message);
        }
      }, [selectedIpa, addLog]);

      // Upload a locally picked IPA to the Host, which saves it into apps/.
      const uploadIpa = useCallback(async (file) => {
        if (!file) return;
        if (!/\.ipa$/i.test(file.name)) {
          addLog('error', '请选择 .ipa 文件');
          return;
        }
        try {
          setStatus('running');
          addLog('info', '正在读取 IPA: ' + file.name + ' (' + (file.size / 1024 / 1024).toFixed(1) + ' MB)');
          const buffer = await file.arrayBuffer();
          const bytes = new Uint8Array(buffer);
          // Chunked base64 to avoid call-stack / argument-length limits on large files.
          let binary = '';
          const CHUNK = 0x8000;
          for (let i = 0; i < bytes.length; i += CHUNK) {
            binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK));
          }
          const base64 = btoa(binary);
          addLog('info', '正在上传到插件目录...');
          const result = await post('uploadIpa', { name: file.name, data: base64 });
          if (result.success) {
            addLog('success', '已导入 IPA: ' + result.name);
            setSelectedIpa(result.path);
            setIpas(prev => {
              const rest = prev.filter(p => p.path !== result.path);
              return [{ name: result.name, path: result.path }, ...rest];
            });
            setStatus('success');
          } else {
            setStatus('error');
            addLog('error', '导入失败: ' + (result.error || ''));
          }
        } catch (error) {
          setStatus('error');
          addLog('error', '导入异常: ' + error.message);
        } finally {
          if (fileInputRef.current) fileInputRef.current.value = '';
        }
      }, [addLog]);

      useEffect(() => {
        loadDevices();
        loadIpas();
        checkSetupStatus();
      }, []);

      const toggleSetup = useCallback(async () => {
        try {
          setSetupRunning(true);
          setStatus('running');
          addLog('info', '正在运行环境设置...');
          const result = await post('runSetup');
          if (result.success) {
            setStatus('success');
            setShowSetup(false);
            addLog('success', 'FairPlay 设置完成');
            checkSetupStatus();
          } else {
            setStatus('error');
            addLog('error', '设置失败: ' + (result.error || result.output || ''));
          }
        } catch (error) {
          setStatus('error');
          addLog('error', '设置异常: ' + error.message);
        } finally {
          setSetupRunning(false);
        }
      }, [addLog, checkSetupStatus]);

      const installIpa = useCallback(async () => {
        if (!selectedDevice) { addLog('error', '请先选择设备'); return; }
        if (!selectedIpa) { addLog('error', '请先选择 IPA'); return; }
        try {
          setIsRunning(true);
          setStatus('running');
          addLog('info', '开始同步并安装: ' + selectedIpa);
          const result = await post('runSyncAndInstall', { udid: selectedDevice, ipaPath: selectedIpa });
          if (result.success) {
            setStatus('success');
            addLog('success', 'IPA 安装成功');
          } else {
            setStatus('error');
            addLog('error', 'IPA 安装失败: ' + (result.error || ''));
          }
        } catch (error) {
          setStatus('error');
          addLog('error', 'IPA 安装异常: ' + error.message);
        } finally {
          setIsRunning(false);
        }
      }, [selectedDevice, selectedIpa, addLog]);

      const statusText = { idle: '待机', running: '正在运行', success: '完成', error: '错误' }[status] || status;

      return h('div', { style: { padding: '12px', maxHeight: 'calc(100vh - 160px)', overflow: 'auto' } }, [
        h('h3', { style: { margin: '0 0 12px 0', fontSize: '16px' } }, 'FairPlay 同步安装'),

        h('div', { style: { ...cardStyle, marginBottom: '10px' } }, [
          h('div', { style: { fontSize: '13px', marginBottom: '6px' } }, '状态: ' + statusText),
          h('div', { style: { fontSize: '11px', opacity: 0.6 } },
            setupStatus && setupStatus.python
              ? `Python: ${setupStatus.python.version || '?'} | pymobiledevice3: ${setupStatus.pymobiledevice3.version || '未安装'}`
              : '环境状态未知'),
        ]),

        showSetup ? h('div', { style: { ...cardStyle, marginBottom: '10px' } }, [
          h('div', { style: { fontSize: '13px', marginBottom: '8px' } }, '环境尚未就绪，请先完成设置（安装 Python 依赖与 usbmuxd）。'),
          h('button', { onClick: toggleSetup, disabled: setupRunning, style: btn('#3b82f6') }, setupRunning ? '设置中...' : '完成设置'),
        ]) : null,

        h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', marginBottom: '10px' } }, [
          h('button', { onClick: loadDevices, style: btn('#10b981') }, '刷新设备'),
          h('button', { onClick: checkSetupStatus, style: btn('#6366f1') }, '检查环境'),
        ]),

        h('div', { style: { ...cardStyle, marginBottom: '10px' } }, [
          h('div', { style: { fontSize: '12px', fontWeight: 600, marginBottom: '4px' } }, '设备:'),
          devices.length === 0
            ? h('div', { style: hintStyle }, '未检测到设备（请连接 iOS 设备并确认已信任电脑）')
            : devices.map(device => h('div', {
                key: device.udid,
                onClick: () => setSelectedDevice(device.udid),
                style: {
                  padding: '6px', marginBottom: '4px', borderRadius: '6px', cursor: 'pointer',
                  background: selectedDevice === device.udid ? 'rgba(59,130,246,0.18)' : 'transparent',
                  border: '1px solid rgba(128,128,128,0.2)',
                },
              }, [
                h('div', { style: { fontSize: '13px', fontWeight: 600 } }, device.productType || device.udid),
                h('div', { style: hintStyle }, `UDID: ${device.udid}  iOS ${device.iosVersion || '?'}`),
              ])),
        ]),

        h('div', { style: { ...cardStyle, marginBottom: '10px' } }, [
          h('div', { style: { fontSize: '12px', fontWeight: 600, marginBottom: '4px' } }, 'IPA 文件 (apps/ 目录):'),
          h('input', {
            ref: fileInputRef,
            type: 'file',
            accept: '.ipa',
            style: { display: 'none' },
            onChange: (e) => {
              const file = e.target.files && e.target.files[0];
              if (file) uploadIpa(file);
            },
          }),
          h('button', {
            onClick: () => fileInputRef.current && fileInputRef.current.click(),
            style: { ...btn('#0ea5e9'), marginBottom: '8px' },
          }, '选择 IPA 文件...'),
          ipas.length === 0
            ? h('div', { style: hintStyle }, '未找到 IPA，点击上方按钮选择，或把 .ipa 文件放入插件的 apps/ 目录')
            : ipas.map(ipa => h('div', {
                key: ipa.path,
                onClick: () => setSelectedIpa(ipa.path),
                style: {
                  padding: '6px', marginBottom: '4px', borderRadius: '6px', cursor: 'pointer',
                  background: selectedIpa === ipa.path ? 'rgba(59,130,246,0.18)' : 'transparent',
                  border: '1px solid rgba(128,128,128,0.2)', fontSize: '12px',
                },
              }, ipa.name)),
        ]),

        h('button', {
          onClick: installIpa,
          disabled: isRunning || !selectedDevice || !selectedIpa,
          style: { ...btn('#7c3aed'), width: '100%', padding: '9px', marginBottom: '10px', opacity: (isRunning || !selectedDevice || !selectedIpa) ? 0.5 : 1 },
        }, isRunning ? '安装中...' : '同步并安装 IPA'),

        h('div', { style: { ...cardStyle } }, [
          h('div', { style: { fontSize: '12px', fontWeight: 600, marginBottom: '4px' } }, '日志:'),
          h('div', { style: { fontSize: '11px', lineHeight: 1.6, whiteSpace: 'pre-wrap', maxHeight: '220px', overflow: 'auto' } },
            logs.length ? logs.join('\n') : '暂无日志'),
          h('div', { ref: logsEndRef }),
        ]),
      ]);
    }

    return {
      inject: ['slots', 'layout'],
      apply(ctx) {
        ctx.slots.inject('sidebar.panellist', function () {
          return ctx.slots.register({
            name: 'sidebar.panellist',
            id: PANEL_ID,
            order: 110,
            label: 'FairPlay 同步安装',
          }, FairPlaySyncPanelIcon);
        });

        ctx.slots.inject('main', function () {
          return ctx.slots.register({
            name: 'main',
            key: PANEL_ID,
          }, ThreeuFPSyncPanel);
        });
      },
    };
  },
});
