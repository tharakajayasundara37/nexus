import { NextResponse } from 'next/server';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

export async function POST(req) {
  let tempInputPath = '';
  let tempOutputPath = '';

  try {
    const data = await req.json();
    if (!data.image || !data.filename) {
      return NextResponse.json({ error: 'Missing image data or filename' }, { status: 400 });
    }

    const category = data.category || 'shirts';
    const viewType = data.viewType || 'front';

    if (data.alreadyCutout) {
      return NextResponse.json({
        success: true,
        url: data.image,
        filename: data.filename,
        backgroundRemoved: true,
        mode: 'client-ai-cutout',
      });
    }

    // Vercel Serverless has no Python rembg runtime: signal browser AI cutout immediately
    if (process.env.VERCEL === '1') {
      return NextResponse.json({
        success: true,
        url: data.image,
        filename: data.filename,
        backgroundRemoved: false,
        mode: 'serverless-client-ai-required',
      });
    }

    const base64Data = data.image.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
    const buffer = Buffer.from(base64Data, 'base64');
    const safeName = Date.now() + '_' + (data.filename.replace(/[^a-zA-Z0-9._-]/g, '') || 'upload.png');
    const needsCutout = category === 'shirts' || category === 'trousers' || category === 'bags' || category === 'dummy' || category === 'runway' || category === 'look';

    if (needsCutout) {
      const workDir = os.tmpdir();
      tempInputPath = path.join(/*turbopackIgnore: true*/ workDir, 'nx_in_' + safeName);
      const useWebp = category === 'dummy' || category === 'runway' || category === 'look' || category === 'bags';
      const outExt = useWebp ? '.webp' : '.png';
      tempOutputPath = path.join(/*turbopackIgnore: true*/ workDir, 'nx_out_' + path.parse(safeName).name + outExt);
      fs.writeFileSync(tempInputPath, buffer);

      const pyScript = path.join(/*turbopackIgnore: true*/ process.cwd(), 'remove_garment_bg.py');
      const pyTimeout = useWebp ? 45000 : 15000;

      for (const pyBin of ['py', 'python', 'python3']) {
        try {
          execFileSync(/*turbopackIgnore: true*/ pyBin, [pyScript, tempInputPath, tempOutputPath, category, viewType], { timeout: pyTimeout });
          if (fs.existsSync(/*turbopackIgnore: true*/ tempOutputPath)) {
            const outBuf = fs.readFileSync(/*turbopackIgnore: true*/ tempOutputPath);
            const mime = useWebp ? 'image/webp' : 'image/png';
            const dataUri = `data:${mime};base64,${outBuf.toString('base64')}`;
            return NextResponse.json({
              success: true,
              url: dataUri,
              filename: safeName,
              backgroundRemoved: true,
              mode: 'python-rembg',
            });
          }
        } catch (pyErr) {
          // Try next Python executable
        }
      }
    }

    return NextResponse.json({
      success: true,
      url: data.image,
      filename: safeName,
      backgroundRemoved: false,
      mode: 'client-ai-required',
    });
  } catch (err) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  } finally {
    try { if (tempInputPath && fs.existsSync(/*turbopackIgnore: true*/ tempInputPath)) fs.unlinkSync(/*turbopackIgnore: true*/ tempInputPath); } catch (e) {}
    try { if (tempOutputPath && fs.existsSync(/*turbopackIgnore: true*/ tempOutputPath)) fs.unlinkSync(/*turbopackIgnore: true*/ tempOutputPath); } catch (e) {}
  }
}
