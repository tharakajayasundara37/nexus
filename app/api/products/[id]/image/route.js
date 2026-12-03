import { NextResponse } from 'next/server';
const { connectToMongo, getMongoStatus } = require('../../../../../lib/mongodb');
const { Product } = require('../../../../../lib/models');

const ALLOWED_FIELDS = new Set(['image', 'frontView', 'sideView', 'rawFrontView', 'rawSideView', 'orbitImages']);

function decodeDataUri(uri) {
  const match = uri.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/);
  if (!match) return null;
  const contentType = match[1].toLowerCase();
  const buffer = Buffer.from(match[2], 'base64');
  return { contentType, buffer };
}

export async function GET(req, { params }) {
  try {
    const { id: prodId } = await params;
    const { searchParams } = new URL(req.url);
    const field = searchParams.get('field') || 'image';

    if (!ALLOWED_FIELDS.has(field)) {
      return NextResponse.json({ error: 'Invalid image field' }, { status: 400 });
    }

    await connectToMongo();
    if (!getMongoStatus().connected) {
      return NextResponse.json({ error: 'Database offline' }, { status: 503 });
    }

    const doc = await Product.findOne({ id: prodId }).select(field).lean();
    if (!doc) {
      return NextResponse.json({ error: 'Product not found' }, { status: 404 });
    }

    let val = doc[field];
    if (field === 'orbitImages') {
      const idx = parseInt(searchParams.get('idx') || '0', 10);
      val = Array.isArray(val) ? val[idx] : null;
    }

    if (!val || typeof val !== 'string') {
      return NextResponse.json({ error: 'Image not found' }, { status: 404 });
    }

    if (val.startsWith('data:image/')) {
      const decoded = decodeDataUri(val);
      if (!decoded) {
        return NextResponse.json({ error: 'Invalid data URI' }, { status: 422 });
      }
      return new NextResponse(decoded.buffer, {
        status: 200,
        headers: {
          'Content-Type': decoded.contentType,
          'Content-Length': String(decoded.buffer.length),
          'Cache-Control': 'public, max-age=31536000, stale-while-revalidate=86400',
        },
      });
    }

    if (val.startsWith('http://') || val.startsWith('https://')) {
      return NextResponse.redirect(val, 302);
    }

    const cleanRel = val.replace(/^\/+/, '');
    if (cleanRel.includes('..')) {
      return NextResponse.json({ error: 'Invalid path' }, { status: 400 });
    }
    return NextResponse.redirect(new URL('/' + cleanRel, req.url), 302);
  } catch (err) {
    console.error('[API Product Image Error]:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
