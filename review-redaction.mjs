export const REVIEW_DIFF_LIMIT = 24_000;

export function redactNamedCredentialAssignments(value) {
  const assignment = /(["']?)(\b(?:token|key|secret|password|credential)s?\b|\b[A-Za-z0-9]+(?:[_-][A-Za-z0-9]+)*[_-](?:token|key|secret|password|credential)s?\b|\b[A-Za-z][A-Za-z0-9]*(?:Token|Key|Secret|Password|Credential)s?\b)\1(\s*[:=]\s*)("[^"\r\n]*"|'[^'\r\n]*'|[^\s,;}\r\n]+)/g;
  return String(value || '').replace(assignment, (match, quote, name, separator, rawValue) => {
    const plain = String(rawValue).replace(/^["']|["']$/g, '');
    const stringLiteral = /^["']/.test(String(rawValue));
    const sensitiveFieldName = /(?:secret|password|credential)/i.test(name)
      || /(?:api|auth|access|client|private|service|stripe|sendgrid|npm|github|gitlab|twilio)(?:[_-]?(?:token|key|secret|password|credential)|(?:Token|Key|Secret|Password|Credential))/i.test(name);
    const genericBareCredential = !stringLiteral && /^(?:tokens?|keys?)$/i.test(name)
      && plain.length >= 16 && /^[A-Za-z]+$/.test(plain);
    const safeExpression = !stringLiteral && (/^(?:true|false|null|undefined|(?:[A-Za-z_$][\w$]*\.)+[A-Za-z_$][\w$]*|[A-Za-z_$][\w$]*)$/.test(plain)
      || /^\{\s*(?:[A-Za-z_$][\w$]*\.)*[A-Za-z_$][\w$]*\s*\}?$/.test(plain));
    if (safeExpression && !genericBareCredential && !sensitiveFieldName) return match;
    const genericQuotedToken = stringLiteral && /^tokens?$/i.test(name) && plain.length > 0;
    const genericQuotedKey = stringLiteral && /^keys?$/i.test(name) && plain.length >= 16;
    const highConfidenceName = genericQuotedToken || genericQuotedKey || genericBareCredential || sensitiveFieldName;
    const credentialShapedValue = plain.length >= 16 && /[A-Za-z]/.test(plain) && (/[0-9]/.test(plain) || /[-_.]/.test(plain));
    return highConfidenceName || credentialShapedValue ? `${quote}${name}${quote}${separator}[REDACTED]` : match;
  });
}

export function sanitizeReviewText(value) {
  return redactNamedCredentialAssignments(value)
    .replace(/-----BEGIN(?: [A-Z0-9]+)* PRIVATE KEY-----[\s\S]*?-----END(?: [A-Z0-9]+)* PRIVATE KEY-----/gi, '[REDACTED PRIVATE KEY]')
    .replace(/\b([a-z][a-z0-9+.-]*:\/\/)([^\s\/:@]+):([^\s\/@]+)@/gi, '$1[REDACTED]@')
    .replace(/(^|\n)([ \t]*(?:(?:\/\/|https?:\/\/)[^\s=]+:)?(?:_authToken|_auth|npmAuthToken|npmAuthIdent|registryPassword)\s*[=:]\s*)[^\r\n]+/gi, '$1$2[REDACTED]')
    .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]{12,}=*\b/gi, 'Bearer [REDACTED]')
    .replace(/\bBasic\s+[A-Za-z0-9+/]{12,}={0,2}\b/gi, 'Basic [REDACTED]')
    .replace(/\b(?:github_pat_[A-Za-z0-9_]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|sk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{16,}|(?:sk|rk)_live_[A-Za-z0-9]{16,}|whsec_[A-Za-z0-9]{16,}|npm_[A-Za-z0-9]{20,}|glpat-[A-Za-z0-9_-]{16,}|hf_[A-Za-z0-9]{20,}|SG\.[A-Za-z0-9_-]{12,}\.[A-Za-z0-9_-]{12,}|AIza[0-9A-Za-z_-]{20,}|AKIA[0-9A-Z]{16}|xox[baprs]-[A-Za-z0-9-]{12,})\b/g, '[REDACTED TOKEN]')
    .replace(/\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, '[REDACTED JWT]');
}

export function redactReviewText(value, maxCharacters = REVIEW_DIFF_LIMIT) {
  return sanitizeReviewText(value).slice(0, maxCharacters);
}

export function containsSensitiveReviewMaterial(value) {
  const source = String(value || '');
  return sanitizeReviewText(source) !== source;
}
