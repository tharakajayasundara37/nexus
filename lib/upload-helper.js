const fs = require('fs');
const path = require('path');

function getUploadsDir() {
  const dir = path.join(process.cwd(), 'public', 'rail_assets', 'uploads');
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function saveBase64Image(dataUri, prefix) {
  if (!dataUri || typeof dataUri !== 'string' || !dataUri.startsWith('data:image/')) {
    return dataUri || '';
  }
  try {
    const extMatch = dataUri.match(/^data:image\/([a-zA-Z0-9.+-]+);base64,/);
    const rawExt = extMatch ? extMatch[1].toLowerCase() : 'png';
    const ext = rawExt === 'jpeg' ? 'jpg' : rawExt.split('+')[0];
    const base64Data = dataUri.replace(/^data:image\/[a-zA-Z0-9.+-]+;base64,/, '');
    const buffer = Buffer.from(base64Data, 'base64');
    const fileName = (prefix || 'img') + '_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7) + '.' + ext;
    const filePath = path.join(getUploadsDir(), fileName);
    fs.writeFileSync(filePath, buffer);
    return 'rail_assets/uploads/' + fileName;
  } catch (err) {
    if (err && err.code !== 'EROFS' && !process.env.VERCEL) {
      console.warn('Fallback to data URI (uploads dir not writable):', err.message);
    }
    return dataUri;
  }
}

module.exports = { getUploadsDir, saveBase64Image };
