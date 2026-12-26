import { AbsoluteFill } from 'remotion';
import { getCompiledTemplate } from '../template-host';
import type { AspectFit, TimelineItem, Watermark } from './types';
import { VisualClipSurface } from './TimelineMediaLayer';
import {isNativeTextTopStrip,isNativeTextTopStripBadge,nativeTextStyle,nativeTextTopStripHeight} from '../../shared/native-text-style';

export function SolidLayer({ item, canvasW, canvasH, borderRadius }: {
  item: TimelineItem;
  canvasW: number;
  canvasH: number;
  borderRadius: number;
}) {
  const color = String(item.props?.color ?? '#1a1a1a');
  return (
    <VisualClipSurface item={item} fit="cover" canvasW={canvasW} canvasH={canvasH} borderRadius={borderRadius}>
      <AbsoluteFill style={{ background: color }} />
    </VisualClipSurface>
  );
}

export function WatermarkLayer({ watermark, canvasH }: { watermark: Watermark; canvasH: number }) {
  const style: React.CSSProperties = {
    position: 'absolute',
    color: '#ffffff',
    opacity: Math.max(0, Math.min(1, watermark.opacity)),
    fontSize: Math.round(canvasH * 0.035),
    fontWeight: 700,
    fontFamily: 'Geist, system-ui, -apple-system, sans-serif',
    textShadow: '0 2px 8px rgba(0,0,0,0.6)',
    whiteSpace: 'nowrap',
  };
  const pad = Math.round(canvasH * 0.04);
  if (watermark.position[0] === 't') style.top = pad;
  else style.bottom = pad;
  if (watermark.position[1] === 'l') style.left = pad;
  else style.right = pad;
  return <AbsoluteFill style={{ pointerEvents: 'none' }}><div style={style}>{watermark.text}</div></AbsoluteFill>;
}

export function TextLayer({ item, canvasW, canvasH, fit }: {
  item: TimelineItem;
  canvasW: number;
  canvasH: number;
  fit: AspectFit;
}) {
  const props = item.props ?? {};
  if(isNativeTextTopStrip(props)){
    const h=nativeTextTopStripHeight(canvasH,props);
    if(isNativeTextTopStripBadge(props)){
      return <div style={{...nativeTextStyle(props),position:'absolute',top:Math.round(canvasH*.022),
        left:Math.round(canvasW*.038),maxWidth:Math.round(canvasW*.58),borderRadius:999,
        padding:`${Math.round(h*.16)}px ${Math.round(canvasW*.032)}px`,border:'1px solid rgba(255,255,255,0.16)',
        display:'inline-flex',alignItems:'center',boxSizing:'border-box',fontSize:Math.round(h*.52),
        fontWeight:600,letterSpacing:'0.01em',fontFamily:'Geist, system-ui, sans-serif',textShadow:'none'}}>
        <span style={{overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{String(props.text??'')}</span>
      </div>;
    }
    const padding=Math.round(canvasW*.045);
    return <div style={{...nativeTextStyle(props),position:'absolute',top:0,left:0,right:0,height:h,padding:`0 ${padding}px`,
      boxSizing:'border-box',display:'flex',justifyContent:'center',alignItems:'center',fontSize:Math.round(h*.6),
      fontFamily:'Geist, system-ui, sans-serif',textShadow:'none'}}>
      <span style={{overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{String(props.text??'')}</span>
    </div>;
  }
  const dw = item.width ?? 1920;
  const dh = item.height ?? 1080;
  const scale = fit === 'cover' ? Math.max(canvasW / dw, canvasH / dh) : Math.min(canvasW / dw, canvasH / dh);
  // New native-canvas text records its inset; old saved titles retain 96px.
  const paddingX = typeof props.paddingX === 'number' && Number.isFinite(props.paddingX) ? Math.max(0, props.paddingX) : 96;
  const pill = props.boxMode === 'pill';
  const dimension = (value: unknown, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.max(0, value) : fallback;
  const pillStyle = pill ? {
    width: 'fit-content', maxWidth: '100%', display: 'inline-block', boxSizing: 'border-box' as const,
    borderRadius: dimension(props.borderRadius, 14),
    padding: `${dimension(props.paddingY, 10)}px ${dimension(props.paddingX, 22)}px`,
  } : { width: '100%' };
  const align = (props.align === 'left' || props.align === 'right' ? props.align : 'center') as 'left' | 'center' | 'right';
  const justify = align === 'left' ? 'flex-start' : align === 'right' ? 'flex-end' : 'center';
  return (
    <AbsoluteFill style={{ justifyContent: 'center', alignItems: 'center', overflow: 'hidden' }}>
      <div style={{ width: dw, height: dh, flexShrink: 0, transform: `scale(${scale})`, display: 'flex', alignItems: 'center', justifyContent: justify, padding: `0 ${pill ? Math.round(dw * 0.06) : paddingX}px`, boxSizing: 'border-box' }}>
        <div style={{ ...nativeTextStyle(props), textAlign: align, ...pillStyle, fontFamily: 'Geist, system-ui, -apple-system, sans-serif', whiteSpace: 'pre-wrap', lineHeight: 1.2 }}>{String(props.text ?? '文字')}</div>
      </div>
    </AbsoluteFill>
  );
}

export function ItemLayer({ item, canvasW, canvasH, fit, borderRadius }: {
  item: TimelineItem;
  canvasW: number;
  canvasH: number;
  fit: AspectFit;
  borderRadius: number;
}) {
  const dw = item.width ?? 1920;
  const dh = item.height ?? 1080;
  const scale = fit === 'cover' ? Math.max(canvasW / dw, canvasH / dh) : Math.min(canvasW / dw, canvasH / dh);
  try {
    const Template = getCompiledTemplate(item.code ?? '');
    return (
      <VisualClipSurface item={item} fit={fit} canvasW={canvasW} canvasH={canvasH} borderRadius={borderRadius}>
        <div style={{ position: 'absolute', inset: 0, display: 'flex', justifyContent: 'center', alignItems: 'center' }}>
          <div style={{ width: dw, height: dh, position: 'relative', flexShrink: 0, transform: `scale(${scale})` }}>
            <Template item={{ props: item.props ?? {}, width: dw, height: dh }} />
          </div>
        </div>
      </VisualClipSurface>
    );
  } catch (error) {
    return (
      <AbsoluteFill style={{ color: '#f88', fontFamily: 'monospace', fontSize: 20, padding: 40, whiteSpace: 'pre-wrap' }}>
        {(item.name + ' — compile error:\n') + (error instanceof Error ? error.message : String(error))}
      </AbsoluteFill>
    );
  }
}
