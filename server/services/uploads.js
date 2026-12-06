import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { AppError } from '../errors.js';

export const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const MAX_DIMENSION = 4096;

const PNG_SIGNATURE = Buffer.from('89504e470d0a1a0a', 'hex');
const PNG_END = Buffer.from('0000000049454e44ae426082', 'hex');

/** Identifies an image from its bytes. The client-supplied type and file name are never consulted. */
export function sniffImage(buf) {
  if (buf.length > 24 && buf.subarray(0, 8).equals(PNG_SIGNATURE) && buf.subarray(-12).equals(PNG_END)) {
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    if (width < 1 || height < 1 || width > MAX_DIMENSION || height > MAX_DIMENSION) return { tooLarge: true };
    return { ext: 'png' };
  }
  if (buf.length > 4 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff && buf.at(-2) === 0xff && buf.at(-1) === 0xd9) {
    return { ext: 'jpg' };
  }
  if (buf.length > 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP' && buf.readUInt32LE(4) + 8 === buf.length) {
    return { ext: 'webp' };
  }
  return null;
}

export const AVATAR_FILE = /^[a-f0-9]{32}\.(png|jpg|webp)$/;
export const AVATAR_TYPES = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

export function createUploads({ config, users }) {
  const dir = path.join(config.uploadDir, 'avatars');
  fs.mkdirSync(dir, { recursive: true });

  return {
    dir,
    saveAvatar(actor, buf) {
      if (!Buffer.isBuffer(buf) || buf.length === 0) {
        throw new AppError(415, 'unsupported_media', 'Send a PNG, JPEG or WebP image.');
      }
      const found = sniffImage(buf);
      if (found?.tooLarge) throw new AppError(422, 'image_too_large', `Images can be at most ${MAX_DIMENSION}px on each side.`);
      if (!found) throw new AppError(415, 'unsupported_media', 'That file is not a PNG, JPEG or WebP image.');

      const name = `${crypto.randomBytes(16).toString('hex')}.${found.ext}`;
      fs.writeFileSync(path.join(dir, name), buf, { flag: 'wx', mode: 0o640 });
      const previous = users.setAvatar(actor, name);
      if (previous && AVATAR_FILE.test(previous)) fs.rmSync(path.join(dir, previous), { force: true });
      return `/media/avatars/${name}`;
    },
  };
}
