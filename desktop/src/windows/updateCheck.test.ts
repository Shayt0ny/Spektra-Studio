import { describe, expect, it, vi } from 'vitest';
import { checkWindowsUpdate, RELEASE_API, selectWindowsRelease } from './updateCheck';
const root = 'https://github.com/Shayt0ny/Spektra-Studio/releases';
const release = (tag = 'v1.3.3', name = 'Spektra-Studio-windows-x64.zip') => ({ tag_name: tag,
  html_url: `${root}/tag/${tag}`, draft: false, prerelease: false,
  assets: [{ name, browser_download_url: `${root}/download/${tag}/${name}`, size: 1234, state: 'uploaded' }] });

describe('Windows release identification', () => {
  it('accepts the owner repository plain v tags, reads package revisions and prefers the ZIP',()=>{
    const r=release('v1.0.14','Spektra-Studio-1.0.14-win.1-Windows-x64.zip');
    r.assets.unshift({name:'Spektra-Studio-1.0.14-win.1-Windows-x64-setup.exe',browser_download_url:`${root}/download/v1.0.14/setup.exe`,size:100,state:'uploaded'});
    expect(selectWindowsRelease([r],'1.0.13-win.1')).toMatchObject({kind:'available',version:'1.0.14-win.1',downloadUrl:r.assets[1]!.browser_download_url});
    expect(selectWindowsRelease([r],'1.0.14-win.1').kind).toBe('current');
    const wrong=release('v1.0.14','Spektra-Studio-1.0.99-win.1-Windows-x64.zip');expect(selectWindowsRelease([wrong],'1.0.13-win.1').kind).toBe('unavailable');
    const upstream=release('v1.0.15','Spektra-Studio-1.0.15-win.1-Windows-x64.zip');upstream.html_url='https://github.com/JamesQiu2005/SpektraLab/releases/tag/v1.0.15';expect(selectWindowsRelease([upstream],'1.0.13-win.1').kind).toBe('unavailable');
  });
  it('compares Studio revisions without offering the higher numbered upstream Mac/legacy product',()=>{
    const studio=(n:number)=>release(`Spektra-Studio-1.0.0-win.${n}`,`Spektra-Studio-1.0.0-win.${n}-Windows-x64.zip`);
    expect(selectWindowsRelease([release('spektralab-v9.0.0','SpektraLab-Windows-x64.zip')],'1.0.0-win.1').kind).toBe('unavailable');
    expect(selectWindowsRelease([studio(1)],'1.0.0-win.1').kind).toBe('current');
    expect(selectWindowsRelease([studio(2),studio(1)],'1.0.0-win.1')).toMatchObject({kind:'available',version:'1.0.0-win.2'});
  });
  it('keeps plain 1.1.0 in the Studio line rather than offering legacy 1.3.4',()=>{
    const next=release('v1.1.1','Spektra-Studio-1.1.1-Windows-x64.zip');
    const old=release('spektralab-v1.3.4','SpektraLab-1.3.4-Windows-x64.zip');
    expect(selectWindowsRelease([old,next],'1.1.0')).toMatchObject({kind:'available',version:'1.1.1'});
    expect(selectWindowsRelease([release('v1.1.0','Spektra-Studio-1.1.0-Windows-x64.zip')],'1.1.0').kind).toBe('current');
  });
  it('does not turn a Mac release or an unsupported architecture into a Windows update', () => {
    for (const name of ['SpektraLab-1.3.3.dmg', 'SpektraLab-macos-arm64.zip', 'SpektraLab-windows-arm64.zip',
      'SpektraLab-windows.zip', 'SpektraLab-windows-x64-source.zip', 'source.zip'])
      expect(selectWindowsRelease([release(undefined, name)], '1.3.1').kind).toBe('unavailable');
  });
  it('chooses the highest published Windows version, ignoring prerelease and draft assets', () => {
    const result = selectWindowsRelease([release(), release('spektralab-v1.4.0-windows'),
      { ...release('spektralab-v5.0.0'), prerelease: true }, { ...release('spektralab-v6.0.0'), draft: true }], '1.3.1');
    expect(result).toMatchObject({ kind: 'available', version: '1.4.0' });
    expect(selectWindowsRelease([release()], '1.4.0').kind).toBe('current');
  });
  it('rejects untrusted release/asset links and unknown version syntax', () => {
    const bad = release(); bad.assets[0]!.browser_download_url = 'https://example.org/update.exe';
    expect(selectWindowsRelease([bad], '1.3.1').kind).toBe('unavailable');
    expect(selectWindowsRelease([{ ...release(), html_url: 'https://github.com.evil.org/releases/tag/v2.0.0' }], '1.3.1').kind).toBe('unavailable');
    expect(selectWindowsRelease([release('nightly')], '1.3.1').kind).toBe('unavailable');
    expect(selectWindowsRelease([], 'broken').kind).toBe('failed');
  });
  it('uses a bounded, cookie-free explicit request and never reports a transport failure as current', async () => {
    const request = vi.fn().mockResolvedValue(new Response(JSON.stringify([release()]), { status: 200 }));
    expect((await checkWindowsUpdate('1.3.1', request)).kind).toBe('available');
    expect(request).toHaveBeenCalledWith(RELEASE_API, expect.objectContaining({ credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' }));
    expect((await checkWindowsUpdate('1.3.1', vi.fn().mockRejectedValue(new Error('offline')))).kind).toBe('failed');
    expect(await checkWindowsUpdate('1.3.1', vi.fn().mockResolvedValue(new Response('', { status: 403, headers: { 'x-ratelimit-remaining': '0' } })))).toMatchObject({ kind: 'failed', reason: expect.stringContaining('rate limit') });
  });
});
