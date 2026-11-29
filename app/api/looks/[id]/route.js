import { NextResponse } from 'next/server';
const { connectToMongo, getMongoStatus } = require('../../../../lib/mongodb');
const { RunwayLook } = require('../../../../lib/models');

function normalizeKitItems(rawItems) {
  if (!Array.isArray(rawItems)) return [];
  return rawItems
    .filter((it) => it && (String(it.title || '').trim() || it.image || Number(it.price) > 0))
    .map((it, idx) => {
      const cat = String(it.categoryLabel || 'SHIRTS').trim().toUpperCase();
      const fallbackTitle = cat === 'TROUSERS' ? 'Tailored Trousers' : cat === 'SHOES' ? 'Footwear' : 'Atelier Piece';
      return {
        id: String(it.id || 'kit-' + Date.now().toString(36) + '-' + idx),
        title: String(it.title || '').trim() || fallbackTitle,
        categoryLabel: cat,
        price: Math.round(Math.max(0, Number(it.price) || 0) * 100) / 100,
        image: it.image ? String(it.image).trim() : '',
        sizes: Array.isArray(it.sizes) && it.sizes.length ? it.sizes : ['S', 'M', 'L', 'XL'],
        pinLeft: String(it.pinLeft || '48%'),
        pinTop: String(it.pinTop || (idx === 0 ? '34%' : idx === 1 ? '62%' : '88%')),
      };
    });
}

export async function PUT(req, { params }) {
  try {
    const { id: lookId } = await params;
    const updates = await req.json();
    if (updates.image) updates.image = String(updates.image).trim();
    if (Array.isArray(updates.kitItems)) {
      updates.kitItems = normalizeKitItems(updates.kitItems);
    }
    updates.updatedAt = new Date();

    await connectToMongo();
    if (getMongoStatus().connected) {
      const updated = await RunwayLook.findOneAndUpdate({ id: lookId }, { $set: updates }, { new: true });
      return NextResponse.json({ success: true, look: updated });
    }
    return NextResponse.json({ error: 'MongoDB offline' }, { status: 503 });
  } catch (err) {
    console.error('[API Looks PUT Error]:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function DELETE(req, { params }) {
  try {
    const { id: lookId } = await params;
    await connectToMongo();
    if (getMongoStatus().connected) {
      await RunwayLook.findOneAndDelete({ id: lookId });
      return NextResponse.json({ success: true, deleted: lookId });
    }
    return NextResponse.json({ error: 'MongoDB offline' }, { status: 503 });
  } catch (err) {
    console.error('[API Looks DELETE Error]:', err);
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
