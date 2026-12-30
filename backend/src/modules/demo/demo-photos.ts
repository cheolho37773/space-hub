import sharp from 'sharp';

// Flat drawings made for the demo: no camera pictures, no people, no external files.
export const SAMPLE_PHOTO_SIZE = Object.freeze({ width: 960, height: 640 });
type Scene = { wall: string; floor: string; table: string; chair: string; layout: 'long' | 'round' | 'sofa' | 'stage' };

const SCENES: Record<string, Scene> = {
  '50000000-0000-4000-8000-000000000001': { wall: '#dfe8ef', floor: '#b9a68c', table: '#7a5b3e', chair: '#35526b', layout: 'long' },
  '50000000-0000-4000-8000-000000000002': { wall: '#e9e4da', floor: '#a7b0a2', table: '#c9b18b', chair: '#4c6b57', layout: 'round' },
  '50000000-0000-4000-8000-000000000003': { wall: '#e6dfe8', floor: '#a899a8', table: '#8a6f86', chair: '#5b4a68', layout: 'sofa' },
  '50000000-0000-4000-8000-000000000004': { wall: '#d9e2e0', floor: '#94a19d', table: '#5f7f7a', chair: '#2f4f4b', layout: 'stage' },
  '50000000-0000-4000-8000-000000000005': { wall: '#efe7dc', floor: '#bb9f83', table: '#9c6b45', chair: '#6b4630', layout: 'long' }
};
export const SAMPLE_PHOTO_IDS = Object.freeze(Object.keys(SCENES));

const box = (x: number, y: number, w: number, h: number, fill: string, r = 10) => `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${r}" fill="${fill}"/>`;

function furniture({ table, chair, layout }: Scene): string {
  if (layout === 'round') {
    return [[300, 440], [400, 520], [560, 520], [660, 440]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r="42" fill="${chair}"/>`).join('')
      + `<ellipse cx="480" cy="440" rx="150" ry="62" fill="${table}"/>`;
  }
  if (layout === 'sofa') return box(170, 380, 270, 120, chair, 28) + box(520, 380, 270, 120, chair, 28) + box(400, 510, 160, 50, table);
  const chairs = (y: number) => [190, 310, 430, 550, 670].map(x => box(x, y, 90, 70, chair, 16)).join('');
  return layout === 'stage' ? box(300, 330, 360, 60, table) + chairs(430) + chairs(530) : chairs(360) + box(150, 430, 660, 80, table, 16) + chairs(520);
}

function drawing(scene: Scene): string {
  const { width, height } = SAMPLE_PHOTO_SIZE;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">`
    + box(0, 0, width, height, scene.wall, 0) + box(0, 330, width, height - 330, scene.floor, 0)
    + box(90, 80, 190, 170, '#f7fbff', 6) + box(182, 80, 6, 170, scene.wall, 0) + box(360, 80, 330, 180, '#26323c', 8) + box(374, 94, 302, 152, '#4f6b80', 4)
    + box(780, 130, 90, 200, '#8d7a63', 6) + furniture(scene) + '</svg>';
}

const rendered = new Map<string, Promise<Buffer>>();

// A fresh copy every time: callers may wipe the buffer after sending it.
export async function samplePhoto(id: string): Promise<Buffer | null> {
  const scene = SCENES[id];
  if (!scene) return null;
  let image = rendered.get(id);
  if (!image) {
    image = sharp(Buffer.from(drawing(scene))).webp({ quality: 80 }).toBuffer();
    rendered.set(id, image);
    image.catch(() => rendered.delete(id));
  }
  return Buffer.from(await image);
}
