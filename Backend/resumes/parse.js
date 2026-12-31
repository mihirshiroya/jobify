const { execFile } = require('node:child_process');
const fs = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const run = require('node:util').promisify(execFile);
const { load } = require('cheerio');

function extract(text) {
  const lines = text.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const fields = {
    name: lines[0]?.slice(0, 180) || '',
    email: text.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i)?.[0] || '',
    phone: text.match(/\+?\d[\d ().-]{7,}\d/)?.[0] || '',
    links: (text.match(/https?:\/\/[^\s]+/g) || []).join('\n'),
    location: '', summary: '', experience: '', education: '', skills: '', certifications: '', projects: '',
  };
  let section;
  for (const line of lines) {
    const heading = line.match(/^(?:(?:technical|professional|work|key|core) )?(summary|experience|education|skills|certifications|projects|location)(?:\s*:\s*(.*))?$/i);
    if (heading) section = heading[1].toLowerCase();
    const value = heading ? heading[2] : line;
    if (section && value) fields[section] += (fields[section] ? '\n' : '') + value;
  }
  return fields;
}

async function parse(bytes) {
  const pdf = bytes.subarray(0, 5).toString() === '%PDF-';
  if (!pdf && bytes.readUInt32LE(0) !== 0x04034b50) throw new Error('Unsupported file');
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'jobify-'));
  const file = path.join(dir, 'upload');
  const options = { timeout: 5000, maxBuffer: 2 * 1024 * 1024 };
  try {
    await fs.writeFile(file, bytes, { mode: 0o600 });
    let text;
    if (pdf) {
      text = (await run('pdftotext', ['-enc', 'UTF-8', file, '-'], options)).stdout;
    } else {
      // Read only the document part, never extract archive paths to disk.
      const { stdout } = await run('unzip', ['-p', file, 'word/document.xml'], options);
      const $ = load(stdout, { xml: true });
      if (!$('w\\:document').length) throw new Error('Invalid document');
      text = $('w\\:p').toArray().map(p => $(p).find('w\\:t').text()).join('\n');
    }
    text = text.replace(/\0/g, '').trim().slice(0, 100000);
    return { format: pdf ? 'pdf' : 'docx', text, fields: extract(text) };
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

module.exports = { parse, extract };
