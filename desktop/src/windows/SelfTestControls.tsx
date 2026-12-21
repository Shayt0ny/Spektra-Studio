import { runSelfTest, useSelfTest } from '../state/selfTest';
import { useSession } from '../state/session';
import { savePresetText } from '../platform/presetFiles';
import { tz } from '../i18n';
import { useState } from 'react';
export function SelfTestControls() {
  const { busy, report, error } = useSelfTest(s => s), [saveError, setSaveError] = useState('');
  const disabled = useSession(s => s.batchExporting || s.developing || s.redecoding || !s.hello?.methods?.includes('self_test'));
  return <div className="settings-group" data-testid="self-test-controls">
    <h3>{tz('Check rendering & export', '检查渲染与导出')}</h3>
    <p className="caption">{tz('Renders a generated colour chart, checks CPU and the selected GPU where available, writes PNG/TIFF and reads them back. Does not open your photos or change edits.', '生成色卡，检查 CPU 和可用的当前 GPU，写入 PNG／TIFF 后读回。不会读取你的照片或改变编辑。')}</p>
    <button className="btn" disabled={disabled || busy} onClick={() => void runSelfTest()} data-testid="run-self-test">{busy ? tz('Checking…', '正在检查…') : tz('Run check', '开始检查')}</button>
    {report && <>
      <p role="status">{report.passed ? tz('Basic render and export checks passed.', '基础渲染与导出检查通过。') : tz('Some checks failed. Save the report to inspect the cause.', '部分检查失败，可保存报告查看原因。')}</p>
      <ul className="caption">{report.entries.map((entry, i) => <li key={i}>{entry.status === 'passed' ? '✓' : entry.status === 'skipped' ? '—' : '✕'} {entry.name}: {entry.detail}</li>)}</ul>
      <button className="btn" onClick={() => { setSaveError(''); void savePresetText('Spektra-render-self-test.json', JSON.stringify({ format: 'spektra-self-test-report', version: 1, report }, null, 2), 'json', tz('Save render check report', '保存渲染检查报告')).catch(e => setSaveError(String(e))); }}>{tz('Save report…', '保存报告…')}</button>
    </>}
    {(error || saveError) && <p className="caption" role="alert">{error || saveError}</p>}
    <p className="caption">{tz('This small-chart check does not certify every camera, driver or large-image memory limit.', '小色卡检查不代表所有相机、驱动或大图内存容量均已验证。')}</p>
  </div>;
}
