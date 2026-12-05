/**
 * A small EXIF reader: enough of TIFF/Exif 2.3 to fill Immich's info panel.
 *
 * Upstream Immich reads EXIF in the server with `exiftool`. Shipping the
 * external binary would mean a non-JS dependency in the package, so the fields
 * the panel shows are parsed here from the JPEG APP1 segment instead. Anything
 * unusual is ignored rather than guessed: a value that cannot be decoded is
 * left out and the UI shows a dash.
 */

export interface ExifInfo {
  make?: string
  model?: string
  lens?: string
  takenAt?: Date
  iso?: number
  fNumber?: number
  exposure?: string
  focal?: number
  latitude?: number
  longitude?: number
  orientation?: number
}

const TAG = {
  Make: 0x010f,
  Model: 0x0110,
  Orientation: 0x0112,
  DateTime: 0x0132,
  ExifIfd: 0x8769,
  GpsIfd: 0x8825,
  DateTimeOriginal: 0x9003,
  Iso: 0x8827,
  FNumber: 0x829d,
  ExposureTime: 0x829a,
  FocalLength: 0x920a,
  LensModel: 0xa434,
} as const

const GPS = { LatRef: 1, Lat: 2, LngRef: 3, Lng: 4 } as const

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 }

function toAscii(bytes: Uint8Array): string {
  let out = ''
  for (const byte of bytes) {
    if (byte === 0) break
    out += String.fromCharCode(byte)
  }
  return out.trim()
}

/** Immich shows exposure as `1/250 s` or `2 s`. */
function formatExposure(value: number): string {
  if (!Number.isFinite(value) || value <= 0) return ''
  if (value >= 1) return `${Math.round(value * 10) / 10} s`
  return `1/${Math.round(1 / value)} s`
}

interface Reader {
  view: DataView
  little: boolean
}

function readValue(reader: Reader, entry: number): { type: number; count: number; offset: number } {
  const { view, little } = reader
  return {
    type: view.getUint16(entry + 2, little),
    count: view.getUint32(entry + 4, little),
    offset: entry + 8,
  }
}

function bytesAt(reader: Reader, entry: number): Uint8Array {
  const { view, little } = reader
  const { type, count, offset } = readValue(reader, entry)
  const size = (TYPE_SIZE[type] ?? 1) * count
  const start = size <= 4 ? offset : view.getUint32(offset, little)
  return new Uint8Array(view.buffer, view.byteOffset + start, size)
}

function numbersAt(reader: Reader, entry: number): number[] {
  const { view, little } = reader
  const { type, count, offset } = readValue(reader, entry)
  const size = (TYPE_SIZE[type] ?? 1) * count
  const start = size <= 4 ? offset : view.getUint32(offset, little)
  const out: number[] = []
  for (let i = 0; i < count; i += 1) {
    switch (type) {
      case 1:
      case 7:
        out.push(view.getUint8(start + i))
        break
      case 3:
        out.push(view.getUint16(start + i * 2, little))
        break
      case 4:
      case 9:
        out.push(view.getUint32(start + i * 4, little))
        break
      case 5:
        out.push(view.getUint32(start + i * 8, little) / view.getUint32(start + i * 8 + 4, little))
        break
      case 10:
        out.push(view.getInt32(start + i * 8, little) / view.getInt32(start + i * 8 + 4, little))
        break
      default:
        out.push(Number.NaN)
    }
  }
  return out
}

function readIfd(reader: Reader, base: number, offset: number, into: (tag: number, entry: number) => void): void {
  const { view, little } = reader
  const start = base + offset
  if (start + 2 > view.byteLength) return
  const count = view.getUint16(start, little)
  for (let i = 0; i < count; i += 1) {
    const entry = start + 2 + i * 12
    if (entry + 12 > view.byteLength) return
    into(view.getUint16(entry, little), entry)
  }
}

function dmsToDegrees(values: number[], ref?: string): number | undefined {
  if (values.length < 3 || values.some((value) => !Number.isFinite(value))) return undefined
  const [degrees, minutes, seconds] = values
  let result = degrees + minutes / 60 + seconds / 3600
  if (ref === 'S' || ref === 'W') result = -result
  return Math.round(result * 1e6) / 1e6
}

const EXIF_HEADER = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00]

/** Finds the `Exif\0\0` TIFF block inside a JPEG's APP1 segment. */
function findTiff(bytes: Uint8Array): { start: number; length: number } | null {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return null
  let cursor = 2
  while (cursor + 4 < bytes.length) {
    if (bytes[cursor] !== 0xff) {
      cursor += 1
      continue
    }
    const marker = bytes[cursor + 1]
    const length = (bytes[cursor + 2] << 8) | bytes[cursor + 3]
    if (marker === 0xe1) {
      const payload = cursor + 4
      const matches = EXIF_HEADER.every((byte, index) => bytes[payload + index] === byte)
      if (matches) return { start: payload + EXIF_HEADER.length, length: length - 8 }
    }
    if (marker === 0xda) break
    cursor += 2 + length
  }
  return null
}

export function readExif(bytes: Uint8Array): ExifInfo {
  const tiff = findTiff(bytes)
  if (!tiff) return {}

  const view = new DataView(bytes.buffer, bytes.byteOffset + tiff.start, tiff.length)
  if (view.byteLength < 8) return {}

  const order = view.getUint16(0, false)
  if (order !== 0x4949 && order !== 0x4d4d) return {}
  const little = order === 0x4949
  if (view.getUint16(2, little) !== 42) return {}

  const reader: Reader = { view, little }
  const info: ExifInfo = {}
  const exifEntries: number[] = []
  const gpsEntries: number[] = []
  let gpsBase = 0

  readIfd(reader, 0, view.getUint32(4, little), (tag, entry) => {
    switch (tag) {
      case TAG.Make:
        info.make = toAscii(bytesAt(reader, entry))
        break
      case TAG.Model:
        info.model = toAscii(bytesAt(reader, entry))
        break
      case TAG.Orientation: {
        const [value] = numbersAt(reader, entry)
        if (Number.isFinite(value)) info.orientation = value
        break
      }
      case TAG.DateTime:
        if (!info.takenAt) info.takenAt = parseExifDate(toAscii(bytesAt(reader, entry)))
        break
      case TAG.ExifIfd: {
        const [offset] = numbersAt(reader, entry)
        if (Number.isFinite(offset)) exifEntries.push(offset)
        break
      }
      case TAG.GpsIfd: {
        const [offset] = numbersAt(reader, entry)
        if (Number.isFinite(offset)) gpsBase = offset
        break
      }
      default:
        break
    }
  })

  for (const offset of exifEntries) {
    readIfd(reader, 0, offset, (tag, entry) => {
      switch (tag) {
        case TAG.DateTimeOriginal: {
          const parsed = parseExifDate(toAscii(bytesAt(reader, entry)))
          if (parsed) info.takenAt = parsed
          break
        }
        case TAG.Iso: {
          const [value] = numbersAt(reader, entry)
          if (Number.isFinite(value)) info.iso = Math.round(value)
          break
        }
        case TAG.FNumber: {
          const [value] = numbersAt(reader, entry)
          if (Number.isFinite(value)) info.fNumber = Math.round(value * 10) / 10
          break
        }
        case TAG.ExposureTime: {
          const [value] = numbersAt(reader, entry)
          const formatted = formatExposure(value)
          if (formatted) info.exposure = formatted
          break
        }
        case TAG.FocalLength: {
          const [value] = numbersAt(reader, entry)
          if (Number.isFinite(value)) info.focal = Math.round(value * 10) / 10
          break
        }
        case TAG.LensModel:
          info.lens = toAscii(bytesAt(reader, entry))
          break
        default:
          break
      }
    })
  }

  if (gpsBase) {
    let latRef: string | undefined
    let lngRef: string | undefined
    let latValues: number[] = []
    let lngValues: number[] = []
    readIfd(reader, 0, gpsBase, (tag, entry) => {
      if (tag === GPS.LatRef) latRef = toAscii(bytesAt(reader, entry))
      else if (tag === GPS.LngRef) lngRef = toAscii(bytesAt(reader, entry))
      else if (tag === GPS.Lat) latValues = numbersAt(reader, entry)
      else if (tag === GPS.Lng) lngValues = numbersAt(reader, entry)
    })
    const lat = dmsToDegrees(latValues, latRef)
    const lng = dmsToDegrees(lngValues, lngRef)
    if (lat !== undefined && lng !== undefined) {
      info.latitude = lat
      info.longitude = lng
    }
  }

  return info
}

/** EXIF dates are `YYYY:MM:DD HH:MM:SS` in local time with no zone. */
function parseExifDate(value: string): Date | undefined {
  const match = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(value)
  if (!match) return undefined
  const [, year, month, day, hour, minute, second] = match.map(Number) as unknown as number[]
  const date = new Date(year, month - 1, day, hour, minute, second)
  return Number.isNaN(date.getTime()) || year < 1970 ? undefined : date
}
