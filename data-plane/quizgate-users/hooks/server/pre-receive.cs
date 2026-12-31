// quizgate-users content policy. Shared by pre-commit (HTTP PUT / MCP writes) and pre-receive.
// Everything under users/ must be one of:
//
//   users/<uuid>/profile.json
//   users/<uuid>/analysis.json
//   users/<uuid>/days/<YYYY-MM-DD>.json
//
// <uuid> is a lowercase v4 UUID. Text JSON objects only; no binaries, no listings. The gateway
// already bounds item size/depth; this hook is the second wall for direct pushes.
import { decodeBase64 } from '@relay/git';

var MAX_BYTES = 262144;
var HEX = '0123456789abcdef';
var DIGITS = '0123456789';

function startsWith(s, prefix) {
  return s.length >= prefix.length && s.slice(0, prefix.length) === prefix;
}

function endsWith(s, suffix) {
  return s.length >= suffix.length && s.slice(s.length - suffix.length) === suffix;
}

function allIn(s, alphabet) {
  for (var i = 0; i < s.length; i++) {
    if (alphabet.indexOf(s.charAt(i)) < 0) return false;
  }
  return true;
}

function isUuid(s) {
  if (s.length !== 36) return false;
  for (var i = 0; i < 36; i++) {
    var c = s.charAt(i);
    if (i === 8 || i === 13 || i === 18 || i === 23) {
      if (c !== '-') return false;
    } else if (i === 14) {
      if (c !== '4') return false;
    } else if (i === 19) {
      if ('89ab'.indexOf(c) < 0) return false;
    } else if (HEX.indexOf(c) < 0) {
      return false;
    }
  }
  return true;
}

function isDay(s) {
  if (s.length !== 10) return false;
  if (s.charAt(4) !== '-' || s.charAt(7) !== '-') return false;
  return allIn(s.slice(0, 4), DIGITS) && allIn(s.slice(5, 7), DIGITS) && allIn(s.slice(8), DIGITS);
}

function validatePath(path, text) {
  var parts = path.split('/');
  if (parts[0] !== 'users' || parts.length < 3) return path + ': only users/<uuid>/... is allowed';
  if (!isUuid(parts[1])) return path + ': bad user key (lowercase v4 uuid required)';
  if (!endsWith(path, '.json')) return path + ': QuizGate user files are .json';
  var file = parts[parts.length - 1];
  var ok = false;
  if (parts.length === 3 && (file === 'profile.json' || file === 'analysis.json')) ok = true;
  if (parts.length === 4 && parts[2] === 'days' && isDay(file.slice(0, file.length - 5))) ok = true;
  if (!ok) return path + ': unexpected path';
  if (text.length > MAX_BYTES) return path + ': file too large';
  if (text.trim().charAt(0) !== '{') return path + ': must be a JSON object';
  return null;
}

export default function run(ctx) {
  var files = ctx.files;
  if (files === null) return true;
  var paths = Object.keys(files);
  for (var i = 0; i < paths.length; i++) {
    var p = paths[i];
    if (!startsWith(p, 'users/')) continue;
    var err = validatePath(p, decodeBase64(files[p]));
    if (err !== null) return { ok: false, error: err };
  }
  return true;
}
