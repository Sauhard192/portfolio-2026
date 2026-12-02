#!/usr/bin/env node
// One-off content prep for case-study videos (not part of the Vite build).
//
//   npm run media:videos            re-encode heavy videos + add missing posters
//   npm run media:videos -- --dry   report only, change nothing
//
// Requires ffmpeg/ffprobe on PATH (macOS: `brew install ffmpeg`).
// Safe to rerun: videos already at or below MAX_SOURCE_MBPS are left alone, and
// existing posters are never replaced. Originals are copied to .media-originals/
// (git-ignored) before being overwritten, and remain in git history.

import { spawnSync } from 'node:child_process'
import { copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(import.meta.dirname, '..')
const PROJECTS = path.join(ROOT, 'src/content/projects')
const BACKUP = path.join(ROOT, '.media-originals')

// Videos above this bitrate get re-encoded. Screen recordings look clean at ~2.5 Mbps.
const MAX_SOURCE_MBPS = 4
const TARGET = { crf: 23, maxrate: '3M', bufsize: '6M' }
// Seconds into the video for the poster frame (avoids a black first frame).
const POSTER_AT = 0.1

const dry = process.argv.includes('--dry')

function run(command, args) {
  const result = spawnSync(command, args, { encoding: 'utf8' })
  if (result.error?.code === 'ENOENT') {
    console.error(`\n${command} not found. Install it first:  brew install ffmpeg\n`)
    process.exit(1)
  }
  if (result.status !== 0) throw new Error(`${command} failed:\n${result.stderr}`)
  return result.stdout
}

function probe(file) {
  const out = run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration,bit_rate', '-of', 'json', file])
  const { format } = JSON.parse(out)
  return { duration: Number(format.duration), mbps: Number(format.bit_rate) / 1e6 }
}

const mb = (bytes) => `${(bytes / 1e6).toFixed(1)}MB`

async function encode(file, label) {
  const before = (await stat(file)).size
  const { mbps } = probe(file)
  if (mbps <= MAX_SOURCE_MBPS) {
    console.log(`  ok        ${label} (${mbps.toFixed(1)} Mbps, ${mb(before)})`)
    return
  }
  if (dry) {
    console.log(`  would encode ${label} (${mbps.toFixed(1)} Mbps, ${mb(before)})`)
    return
  }
  const temporary = `${file}.encoding.mp4`
  run('ffmpeg', ['-y', '-v', 'error', '-i', file,
    '-c:v', 'libx264', '-preset', 'slow', '-crf', String(TARGET.crf),
    '-maxrate', TARGET.maxrate, '-bufsize', TARGET.bufsize,
    '-profile:v', 'high', '-pix_fmt', 'yuv420p',
    // Videos always play muted, so audio is dropped. faststart lets playback begin early.
    '-an', '-movflags', '+faststart', temporary])
  const after = (await stat(temporary)).size
  if (after >= before) {
    await rm(temporary)
    console.log(`  kept      ${label} (re-encode was not smaller)`)
    return
  }
  const backup = path.join(BACKUP, path.relative(PROJECTS, file))
  await mkdir(path.dirname(backup), { recursive: true })
  if (!existsSync(backup)) await copyFile(file, backup)
  await rename(temporary, file)
  console.log(`  encoded   ${label}: ${mb(before)} → ${mb(after)}`)
}

async function poster(directory, entry, label) {
  if (entry.poster) return null
  const name = `${path.basename(entry.video, path.extname(entry.video))}-poster.jpg`
  if (dry) {
    console.log(`  would add poster ${name} for ${label}`)
    return null
  }
  const output = path.join(directory, name)
  if (!existsSync(output)) {
    run('ffmpeg', ['-y', '-v', 'error', '-ss', String(POSTER_AT), '-i', path.join(directory, entry.video),
      '-frames:v', '1', '-q:v', '2', output])
  }
  console.log(`  poster    ${label} → ${name}`)
  return name
}

// Insert `"poster"` right after the matching `"video"` line, keeping hand formatting.
function addPosterLine(source, video, posterName) {
  const escaped = video.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const pattern = new RegExp(`^(\\s*)("video"\\s*:\\s*"${escaped}")`, 'm')
  if (!pattern.test(source)) throw new Error(`Could not find "video": "${video}" to add its poster.`)
  return source.replace(pattern, `$1$2,\n$1"poster": ${JSON.stringify(posterName)}`)
}

// Every { video: "x.mp4" } object in a project's sections, single or grouped.
function videoEntries(info) {
  return (info.sections ?? []).flatMap((section) => (
    section.video ? [section] : Array.isArray(section.videos) ? section.videos : []
  ))
}

const projects = (await readdir(PROJECTS, { withFileTypes: true })).filter((entry) => entry.isDirectory())
for (const project of projects) {
  const directory = path.join(PROJECTS, project.name)
  const infoPath = path.join(directory, 'info.json')
  if (!existsSync(infoPath)) continue
  const original = await readFile(infoPath, 'utf8')
  const entries = videoEntries(JSON.parse(original))
  if (entries.length === 0) continue
  console.log(project.name)
  let source = original
  for (const entry of entries) {
    const label = `${project.name}/${entry.video}`
    await encode(path.join(directory, entry.video), label)
    const posterName = await poster(directory, entry, label)
    if (posterName) source = addPosterLine(source, entry.video, posterName)
  }
  if (source !== original) {
    JSON.parse(source) // Never write invalid JSON.
    await writeFile(infoPath, source)
  }
}
if (dry) console.log('\nDry run: nothing changed.')
