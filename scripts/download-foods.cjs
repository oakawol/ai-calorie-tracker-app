const fs = require('node:fs/promises');
const path = require('node:path');
const photos = { toast: 'photo-1525351484163-7529414344d8', latte: 'photo-1514432324607-a09d9b4aefdd', bowl: 'photo-1546069901-ba9599a7e63c', yogurt: 'photo-1488477181946-6428a0291777', almonds: 'photo-1508061253366-f7da158b6d46' };
async function main() {
  const directory = path.resolve(__dirname, '../assets/foods');
  await fs.mkdir(directory, { recursive: true });
  const results = await Promise.allSettled(Object.entries(photos).map(async ([name, photo]) => {
    const response = await fetch(`https://images.unsplash.com/${photo}?w=160&h=160&fit=crop&q=80`, { signal: AbortSignal.timeout(20000) });
    if (!response.ok) throw new Error(`${name}: ${response.status}`);
    await fs.writeFile(path.join(directory, `${name}.jpg`), Buffer.from(await response.arrayBuffer()));
    console.log(`Saved ${name}`);
  }));
  for (const result of results) if (result.status === 'rejected') { console.error(result.reason.message); process.exitCode = 1; }
}
main();
