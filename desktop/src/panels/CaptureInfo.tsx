import type {FileMetadata} from '@shared/protocol';
import {captureInformation,type CaptureField} from '@shared/captureInfo';
import {tz} from '../i18n';
const labels:Record<CaptureField,[string,string]>={camera:['Camera','相机'],lens:['Lens','镜头'],iso:['Sensitivity','感光度'],shutter:['Shutter','快门'],aperture:['Aperture','光圈'],focal:['Focal length','焦距'],dimensions:['Source dimensions','原图尺寸'],captured:['Captured','拍摄时间']};
export function CaptureInfo({metadata,size}:{metadata?:FileMetadata|null;size?:{width:number;height:number}|null}){
  // 拍摄信息已经在会话里了，别为显示这一行再解一次 RAW。
  const info=captureInformation(metadata,size);if(!info)return null;
  return <details className="capture-info" data-testid="capture-info">
    <summary aria-label={tz('Capture information','拍摄信息')} title={info.summary}><span>{tz('Capture','拍摄信息')}</span><span className="capture-info-summary">{info.summary}</span></summary>
    <dl>{info.rows.map(row=><div key={row.key}><dt>{tz(...labels[row.key])}</dt><dd>{row.value}</dd></div>)}</dl>
  </details>;
}
