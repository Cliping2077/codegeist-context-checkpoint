// Structural Atlassian Document Format (ADF) & Markdown section-level fingerprint analyzer
// + automatic Confluence Cloud page link extractor.
// Stores ZERO plaintext prose in snapshots — only structural hashes and counts — while enabling
// exact live section/facet drift pinpointing (headings, checklists, code blocks, tables, links).
import { hashValue } from './checkpoint.mjs';

export const MAX_ADF_SECTIONS = 128;

function extractPlainText(node, acc = [], depth = 0) {
  if (!node || depth > 40) return acc;
  if (typeof node === 'string') {
    acc.push(node);
    return acc;
  }
  if (typeof node !== 'object') return acc;
  if (typeof node.text === 'string') {
    acc.push(node.text);
  } else if (node.attrs && typeof node.attrs === 'object') {
    if (typeof node.attrs.text === 'string' && node.attrs.text.trim()) {
      acc.push(node.attrs.text);
    } else if (typeof node.attrs.shortName === 'string' && node.attrs.shortName.trim()) {
      acc.push(node.attrs.shortName);
    } else if (
      (node.type === 'inlineCard' || node.type === 'blockCard') &&
      typeof node.attrs.url === 'string' &&
      node.attrs.url.trim()
    ) {
      acc.push(node.attrs.url);
    } else if (node.type === 'date' && node.attrs.timestamp) {
      acc.push(String(node.attrs.timestamp));
    }
  }
  if (Array.isArray(node.content)) {
    for (const child of node.content) {
      extractPlainText(child, acc, depth + 1);
    }
  }
  return acc;
}

function collectFacetsFromAdfNode(node, facets, depth = 0) {
  if (!node || typeof node !== 'object' || depth > 48) return;

  const type = node.type;
  if (type === 'taskItem') {
    facets.taskItems.push({
      state: node.attrs?.state === 'DONE' ? 'DONE' : 'TODO',
      text: extractPlainText(node).join(' ').trim(),
    });
  } else if (type === 'codeBlock') {
    facets.codeBlocks.push({
      language: typeof node.attrs?.language === 'string' ? node.attrs.language : '',
      code: extractPlainText(node).join(''),
    });
  } else if (type === 'table') {
    facets.tables.push(node);
  } else if (type === 'listItem') {
    facets.listItemCount += 1;
  }

  // Inline / card URLs (including Smart Link attrs.data.url)
  if (type === 'inlineCard' || type === 'blockCard' || type === 'embedCard') {
    if (typeof node.attrs?.url === 'string' && node.attrs.url.trim()) {
      facets.urls.add(node.attrs.url.trim());
    }
    if (typeof node.attrs?.data?.url === 'string' && node.attrs.data.url.trim()) {
      facets.urls.add(node.attrs.data.url.trim());
    }
  }

  if (Array.isArray(node.marks)) {
    for (const mark of node.marks) {
      if (mark?.type === 'link' && typeof mark.attrs?.href === 'string') {
        facets.urls.add(mark.attrs.href.trim());
      }
    }
  }

  if (Array.isArray(node.content)) {
    for (const child of node.content) {
      collectFacetsFromAdfNode(child, facets, depth + 1);
    }
  }
}

function analyzeMarkdownString(text, maxBytes = undefined) {
  const normalized = text.normalize('NFC').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const rawSections = [];
  let current = { level: 0, headingText: '(Preamble)', bodyLines: [] };

  const taskItems = [];
  const codeBlocks = [];
  const markdownTables = [];
  let currentTableLines = [];
  const urls = new Set();
  let inFence = false;
  let fenceLang = '';
  let fenceLines = [];

  for (const line of lines) {
    const fenceMatch = line.match(/^```(\S*)\s*$/);
    if (fenceMatch) {
      if (currentTableLines.length >= 2) {
        markdownTables.push(currentTableLines.join('\n'));
      }
      currentTableLines = [];
      if (!inFence) {
        inFence = true;
        fenceLang = fenceMatch[1] || '';
        fenceLines = [];
      } else {
        inFence = false;
        codeBlocks.push({ language: fenceLang, code: fenceLines.join('\n') });
      }
      current.bodyLines.push(line);
      continue;
    }

    if (inFence) {
      fenceLines.push(line);
      current.bodyLines.push(line);
      continue;
    }

    if (/^\s*\|.+\|\s*$/.test(line)) {
      currentTableLines.push(line.trim());
    } else {
      if (currentTableLines.length >= 2) {
        markdownTables.push(currentTableLines.join('\n'));
      }
      currentTableLines = [];
    }

    const headingMatch = line.match(/^(#{1,6})\s+(.+?)\s*$/);
    if (headingMatch) {
      if (current.level > 0 || current.bodyLines.some((l) => l.trim().length > 0)) {
        rawSections.push(current);
      }
      current = {
        level: headingMatch[1].length,
        headingText: headingMatch[2].trim(),
        bodyLines: [],
      };
      continue;
    }

    const taskMatch = line.match(/^\s*[-*]\s+\[([ xX])\]\s+(.*)$/);
    if (taskMatch) {
      taskItems.push({
        state: taskMatch[1].toLowerCase() === 'x' ? 'DONE' : 'TODO',
        text: taskMatch[2].trim(),
      });
    }

    const urlMatches = line.match(/https?:\/\/[^\s)>\]]+/g);
    if (urlMatches) {
      for (const u of urlMatches) urls.add(u);
    }

    current.bodyLines.push(line);
  }

  if (currentTableLines.length >= 2) {
    markdownTables.push(currentTableLines.join('\n'));
  }

  if (current.level > 0 || current.bodyLines.some((l) => l.trim().length > 0)) {
    rawSections.push(current);
  }

  const truncatedSections = rawSections.length > MAX_ADF_SECTIONS;
  const sections = rawSections.slice(0, MAX_ADF_SECTIONS).map((sec, idx) => {
    const rawPreview = sec.bodyLines.join(' ').replace(/\s+/g, ' ').trim();
    return {
      ordinal: idx,
      level: sec.level,
      headingText: sec.headingText,
      headingHash: hashValue(sec.headingText, maxBytes),
      bodyHash: hashValue(sec.bodyLines.join('\n').trim(), maxBytes),
      blockCount: sec.bodyLines.filter((l) => l.trim().length > 0).length,
      previewText: rawPreview.length > 480 ? `${rawPreview.slice(0, 480)}…` : rawPreview,
    };
  });

  const sortedUrls = Array.from(urls).sort();
  return {
    sections,
    truncatedSections,
    facets: {
      checklistCount: taskItems.length,
      checklistDoneCount: taskItems.filter((t) => t.state === 'DONE').length,
      checklistHash: hashValue(taskItems, maxBytes),
      codeBlockCount: codeBlocks.length,
      codeBlocksHash: hashValue(codeBlocks, maxBytes),
      tableCount: markdownTables.length,
      tablesHash: hashValue(markdownTables, maxBytes),
      linkCount: sortedUrls.length,
      linksHash: hashValue(sortedUrls, maxBytes),
    },
    extractedUrls: sortedUrls,
  };
}

/**
 * Analyzes an ADF JSON document (or plain string / null description) into:
 * - live sections (with headingText for live UI display)
 * - storage-safe profile (hashes + numeric counts ONLY, zero raw prose)
 * - extracted URLs (for automatic Confluence spec discovery)
 */
export function analyzeDescriptionStructure(description, options = {}) {
  const maxBytes = options?.maxBytes;
  if (description === null || description === undefined) {
    const emptyHash = hashValue([]);
    return {
      liveSections: [],
      profile: {
        sectionCount: 0,
        truncatedSections: false,
        sections: [],
        facets: {
          checklistCount: 0,
          checklistDoneCount: 0,
          checklistHash: emptyHash,
          codeBlockCount: 0,
          codeBlocksHash: emptyHash,
          tableCount: 0,
          tablesHash: emptyHash,
          linkCount: 0,
          linksHash: emptyHash,
        },
      },
      extractedUrls: [],
    };
  }

  if (typeof description === 'string') {
    const md = analyzeMarkdownString(description, maxBytes);
    return {
      liveSections: md.sections.map((s) => ({
        ordinal: s.ordinal,
        level: s.level,
        headingText: s.headingText,
        headingHash: s.headingHash,
        bodyHash: s.bodyHash,
        blockCount: s.blockCount,
        ...(s.previewText ? { previewText: s.previewText } : {}),
      })),
      profile: {
        sectionCount: md.sections.length,
        truncatedSections: Boolean(md.truncatedSections),
        sections: md.sections.map((s) => ({
          ordinal: s.ordinal,
          level: s.level,
          headingHash: s.headingHash,
          bodyHash: s.bodyHash,
          blockCount: s.blockCount,
        })),
        facets: md.facets,
      },
      extractedUrls: md.extractedUrls,
    };
  }

  if (typeof description !== 'object' || !Array.isArray(description.content)) {
    const fallbackHash = hashValue(description, maxBytes);
    const emptyArrHash = hashValue([]);
    return {
      liveSections: [
        {
          ordinal: 0,
          level: 0,
          headingText: '(Structured content)',
          headingHash: hashValue('(Structured content)'),
          bodyHash: fallbackHash,
          blockCount: 1,
        },
      ],
      profile: {
        sectionCount: 1,
        truncatedSections: false,
        sections: [
          {
            ordinal: 0,
            level: 0,
            headingHash: hashValue('(Structured content)'),
            bodyHash: fallbackHash,
            blockCount: 1,
          },
        ],
        facets: {
          checklistCount: 0,
          checklistDoneCount: 0,
          checklistHash: emptyArrHash,
          codeBlockCount: 0,
          codeBlocksHash: emptyArrHash,
          tableCount: 0,
          tablesHash: emptyArrHash,
          linkCount: 0,
          linksHash: emptyArrHash,
        },
      },
      extractedUrls: [],
    };
  }

  const globalFacets = {
    taskItems: [],
    codeBlocks: [],
    tables: [],
    listItemCount: 0,
    urls: new Set(),
  };

  const UNWRAP_CONTAINERS = new Set([
    'layoutSection',
    'layoutColumn',
    'expand',
    'nestedExpand',
    'panel',
    'blockquote',
  ]);

  function subtreeContainsStructuralSection(node, depth = 0) {
    if (!node || typeof node !== 'object' || depth > 32) return false;
    if (node.type === 'heading') return true;
    if (
      (node.type === 'expand' || node.type === 'nestedExpand') &&
      typeof node.attrs?.title === 'string' &&
      node.attrs.title.trim().length > 0
    ) {
      return true;
    }
    if (Array.isArray(node.content)) {
      for (const child of node.content) {
        if (subtreeContainsStructuralSection(child, depth + 1)) return true;
      }
    }
    return false;
  }

  function flattenAdfStructuralBlocks(nodes, out = [], depth = 0, inheritedContainerMeta = null) {
    if (!Array.isArray(nodes) || depth > 32) return out;
    for (const node of nodes) {
      if (!node || typeof node !== 'object') {
        out.push(node);
        continue;
      }
      if (
        (node.type === 'expand' || node.type === 'nestedExpand') &&
        typeof node.attrs?.title === 'string' &&
        node.attrs.title.trim().length > 0
      ) {
        out.push({ __pushExpandHeading: true, headingText: node.attrs.title.trim(), level: 3 });
        flattenAdfStructuralBlocks(node.content || [], out, depth + 1, inheritedContainerMeta);
        out.push({ __popExpandHeading: true });
        continue;
      }
      if (
        UNWRAP_CONTAINERS.has(node.type) &&
        Array.isArray(node.content) &&
        subtreeContainsStructuralSection(node)
      ) {
        const nextMeta =
          node.attrs && Object.keys(node.attrs).length > 0
            ? [...(inheritedContainerMeta || []), { type: node.type, attrs: node.attrs }]
            : inheritedContainerMeta;
        flattenAdfStructuralBlocks(node.content, out, depth + 1, nextMeta);
        continue;
      }
      if (inheritedContainerMeta && inheritedContainerMeta.length > 0 && node.type !== 'heading') {
        out.push({ ...node, __containerPath: inheritedContainerMeta });
      } else {
        out.push(node);
      }
    }
    return out;
  }

  const rawSections = [];
  let current = { level: 0, headingText: '(Preamble)', bodyNodes: [] };
  const parentHeadingStack = [];

  for (const topNode of description.content) {
    collectFacetsFromAdfNode(topNode, globalFacets, 0);
  }

  const structuralNodes = flattenAdfStructuralBlocks(description.content);
  const resumeCounts = new Map();
  const shouldEmitSection = (sec) =>
    sec.resumedFromExpand ? sec.bodyNodes.length > 0 : sec.level > 0 || sec.bodyNodes.length > 0;

  for (const blockNode of structuralNodes) {
    if (blockNode && blockNode.__pushExpandHeading) {
      if (shouldEmitSection(current)) {
        rawSections.push(current);
      }
      parentHeadingStack.push({
        level: current.level,
        baseHeadingText: current.baseHeadingText || current.headingText,
      });
      current = {
        level: blockNode.level,
        headingText: blockNode.headingText,
        baseHeadingText: blockNode.headingText,
        bodyNodes: [],
        resumedFromExpand: false,
      };
      continue;
    }
    if (blockNode && blockNode.__popExpandHeading) {
      if (shouldEmitSection(current)) {
        rawSections.push(current);
      }
      const resumed = parentHeadingStack.pop() || { level: 0, baseHeadingText: '(Preamble)' };
      const baseText = resumed.baseHeadingText || '(Preamble)';
      const nextCount = (resumeCounts.get(baseText) || 0) + 1;
      resumeCounts.set(baseText, nextCount);
      const contLabel =
        nextCount === 1 ? `${baseText} (cont.)` : `${baseText} (cont. ${nextCount})`;
      current = {
        level: resumed.level,
        headingText: contLabel,
        baseHeadingText: baseText,
        bodyNodes: [],
        resumedFromExpand: true,
      };
      continue;
    }
    if (blockNode && blockNode.type === 'heading') {
      if (shouldEmitSection(current)) {
        rawSections.push(current);
      }
      const level = Number(blockNode.attrs?.level) || 1;
      const headingText =
        extractPlainText(blockNode).join(' ').replace(/\s+/g, ' ').trim() || '(Untitled heading)';
      current = {
        level,
        headingText,
        baseHeadingText: headingText,
        bodyNodes: [],
        resumedFromExpand: false,
      };
    } else {
      current.bodyNodes.push(blockNode);
    }
  }

  if (shouldEmitSection(current)) {
    rawSections.push(current);
  }

  const truncatedSections = rawSections.length > MAX_ADF_SECTIONS;
  const capped = rawSections.slice(0, MAX_ADF_SECTIONS);

  const liveSections = capped.map((sec, idx) => {
    const rawPreview = sec.bodyNodes
      .map((n) => extractPlainText(n).join(' '))
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();
    const previewText = rawPreview.length > 480 ? `${rawPreview.slice(0, 480)}…` : rawPreview;
    return {
      ordinal: idx,
      level: sec.level,
      headingText: sec.headingText,
      headingHash: hashValue(sec.headingText, maxBytes),
      bodyHash: hashValue(sec.bodyNodes, maxBytes),
      blockCount: sec.bodyNodes.length,
      ...(previewText ? { previewText } : {}),
    };
  });

  const sortedUrls = Array.from(globalFacets.urls).sort();
  const facets = {
    checklistCount: globalFacets.taskItems.length,
    checklistDoneCount: globalFacets.taskItems.filter((t) => t.state === 'DONE').length,
    checklistHash: hashValue(globalFacets.taskItems, maxBytes),
    codeBlockCount: globalFacets.codeBlocks.length,
    codeBlocksHash: hashValue(globalFacets.codeBlocks, maxBytes),
    tableCount: globalFacets.tables.length,
    tablesHash: hashValue(globalFacets.tables, maxBytes),
    linkCount: sortedUrls.length,
    linksHash: hashValue(sortedUrls, maxBytes),
  };

  return {
    liveSections,
    profile: {
      sectionCount: liveSections.length,
      truncatedSections,
      sections: liveSections.map((s) => ({
        ordinal: s.ordinal,
        level: s.level,
        headingHash: s.headingHash,
        bodyHash: s.bodyHash,
        blockCount: s.blockCount,
      })),
      facets,
    },
    extractedUrls: sortedUrls,
  };
}

/**
 * Compares a stored structural ADF profile against a live analyzed description,
 * labeling changed/added sections using LIVE readable heading titles (never exposing missing historical prose).
 */
export function diffAdfProfiles(baselineProfile, liveAnalysis) {
  if (!baselineProfile || !liveAnalysis?.profile) {
    return { facetChanges: [], sectionDiffs: [] };
  }

  const baseFacets = baselineProfile.facets || {};
  const curFacets = liveAnalysis.profile.facets || {};
  const facetChanges = [];

  if (baseFacets.checklistHash && baseFacets.checklistHash !== curFacets.checklistHash) {
    facetChanges.push({
      facet: 'checklist',
      label: `Task checklist modified (${curFacets.checklistDoneCount}/${curFacets.checklistCount} done)`,
    });
  }
  if (baseFacets.codeBlocksHash && baseFacets.codeBlocksHash !== curFacets.codeBlocksHash) {
    facetChanges.push({
      facet: 'codeBlocks',
      label: `Code blocks / snippets modified (${curFacets.codeBlockCount} live)`,
    });
  }
  if (baseFacets.tablesHash && baseFacets.tablesHash !== curFacets.tablesHash) {
    facetChanges.push({
      facet: 'tables',
      label: `Specification tables modified (${curFacets.tableCount} live)`,
    });
  }
  if (baseFacets.linksHash && baseFacets.linksHash !== curFacets.linksHash) {
    facetChanges.push({
      facet: 'links',
      label: `Embedded reference links modified (${curFacets.linkCount} live)`,
    });
  }

  const baseSections = Array.isArray(baselineProfile.sections) ? baselineProfile.sections : [];
  const liveSections = Array.isArray(liveAnalysis.liveSections) ? liveAnalysis.liveSections : [];

  // Match sections by headingHash (for uniquely headed sections) or ordinal fallback
  const baseByHeading = new Map();
  const duplicateBaseHeadings = new Set();
  for (const s of baseSections) {
    if (baseByHeading.has(s.headingHash)) duplicateBaseHeadings.add(s.headingHash);
    else baseByHeading.set(s.headingHash, s);
  }

  const matchedBaseOrdinals = new Set();
  const sectionDiffs = [];

  for (const liveSec of liveSections) {
    let matchedBase = null;
    if (!duplicateBaseHeadings.has(liveSec.headingHash) && baseByHeading.has(liveSec.headingHash)) {
      matchedBase = baseByHeading.get(liveSec.headingHash);
    } else if (
      baseSections[liveSec.ordinal] &&
      !matchedBaseOrdinals.has(baseSections[liveSec.ordinal].ordinal)
    ) {
      matchedBase = baseSections[liveSec.ordinal];
    }

    if (!matchedBase) {
      sectionDiffs.push({
        changeType: 'section_added',
        ordinal: liveSec.ordinal,
        level: liveSec.level,
        liveHeading: liveSec.headingText,
        ...(liveSec.previewText ? { livePreview: liveSec.previewText } : {}),
      });
    } else {
      matchedBaseOrdinals.add(matchedBase.ordinal);
      const headingChanged = matchedBase.headingHash !== liveSec.headingHash;
      const bodyChanged = matchedBase.bodyHash !== liveSec.bodyHash;
      if (headingChanged || bodyChanged) {
        sectionDiffs.push({
          changeType: headingChanged && bodyChanged
            ? 'heading_and_body_modified'
            : headingChanged
            ? 'heading_renamed'
            : 'section_body_modified',
          ordinal: liveSec.ordinal,
          level: liveSec.level,
          liveHeading: liveSec.headingText,
          capturedBodyShort: matchedBase.bodyHash.slice(0, 10),
          currentBodyShort: liveSec.bodyHash.slice(0, 10),
          ...(liveSec.previewText ? { livePreview: liveSec.previewText } : {}),
        });
      }
    }
  }

  let removedCount = 0;
  for (const baseSec of baseSections) {
    if (!matchedBaseOrdinals.has(baseSec.ordinal)) {
      removedCount += 1;
    }
  }
  if (removedCount > 0) {
    sectionDiffs.push({
      changeType: 'sections_removed',
      removedCount,
    });
  }

  return { facetChanges, sectionDiffs };
}

/**
 * Decodes a Confluence Cloud "Copy link" TinyLink token (`/wiki/x/<tinyCode>`)
 * into its canonical numeric Confluence page ID string using Atlassian's little-endian
 * URL-safe Base64 packing (`altchars='_-'`, i.e. `_` -> `+`, `-` -> `/`).
 */
export function decodeConfluenceTinyLink(tinyCode) {
  if (typeof tinyCode !== 'string' || !/^[A-Za-z0-9_-]{1,12}$/.test(tinyCode)) {
    return null;
  }
  if (tinyCode.length % 4 === 1) {
    return null;
  }
  const stdBase64 = tinyCode.replace(/_/g, '+').replace(/-/g, '/');
  const padLen = (4 - (stdBase64.length % 4)) % 4;
  const padded = stdBase64 + '='.repeat(padLen);
  const buf = Buffer.from(padded, 'base64');
  if (buf.length === 0 || buf.length > 8) {
    return null;
  }
  // Reject non-canonical base64 strings that decode/re-encode differently
  const reEncoded = buf.toString('base64').replace(/=+$/, '');
  if (reEncoded !== stdBase64) {
    return null;
  }
  let pageId = 0n;
  for (let i = 0; i < buf.length; i++) {
    pageId |= BigInt(buf[i]) << BigInt(8 * i);
  }
  if (pageId <= 0n) {
    return null;
  }
  const decimal = pageId.toString(10);
  return decimal.length <= 20 ? decimal : null;
}

export function encodeConfluenceTinyLink(pageId) {
  const numStr = String(pageId || '').trim();
  if (!/^[1-9][0-9]{0,19}$/.test(numStr)) return null;
  let val = BigInt(numStr);
  const bytes = [];
  while (val > 0n) {
    bytes.push(Number(val & 0xffn));
    val >>= 8n;
  }
  if (bytes.length === 0 || bytes.length > 8) return null;
  return Buffer.from(bytes)
    .toString('base64')
    .replace(/=+$/, '')
    .replace(/\+/g, '_')
    .replace(/\//g, '-');
}

/**
 * Extracts numeric Confluence Cloud page IDs from Jira Remote Links and embedded Confluence URLs.
 * Supports:
 * - Jira native Confluence remote links (`globalId` containing `pageId=12345`)
 * - Confluence Cloud URLs (`/wiki/spaces/<SPACE>/pages/<pageId>` or `/wiki/pages/viewpage.action?pageId=<pageId>`)
 * - Atlassian Custom Domain Confluence URLs (`/spaces/<SPACE>/pages/<pageId>`, `/x/<tinyId>`)
 * - Confluence Cloud "Copy link" TinyLinks (`/wiki/x/<tinyId>`)
 * - Cross-site protection: when `tenantHost` is known, ignores third-party external hostnames
 *   so partner/vendor Confluence links never brick local verification into `404 CANNOT_VERIFY`.
 */
function isForgeGatewayHost(host) {
  if (!host) return false;
  return (
    host === 'api.atlassian.com' ||
    host === 'api.stg.atlassian.com' ||
    host.endsWith('.api.atlassian.com')
  );
}

function getOrgRegistrableDomain(host) {
  const parts = String(host || '')
    .toLowerCase()
    .split('.')
    .filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  // Multi-part country TLDs (e.g. acme.co.uk, acme.com.au)
  const secondLevelCcTlds = new Set(['co', 'com', 'org', 'net', 'gov', 'edu']);
  if (
    parts.length >= 3 &&
    parts[parts.length - 1].length === 2 &&
    secondLevelCcTlds.has(parts[parts.length - 2])
  ) {
    return parts.slice(-3).join('.');
  }
  return parts.slice(-2).join('.');
}

export function normalizeTenantHostname(siteUrlOrHost) {
  if (typeof siteUrlOrHost !== 'string' || !siteUrlOrHost.trim()) return null;
  const trimmed = siteUrlOrHost.trim();
  let host = trimmed.toLowerCase();
  if (trimmed.includes('://')) {
    try {
      host = new URL(trimmed).hostname.toLowerCase();
    } catch {
      return null;
    }
  } else {
    host = host.split('/')[0].split(':')[0];
  }
  if (!host || isForgeGatewayHost(host)) return null;
  return host;
}

function isDedicatedConfluenceSubdomain(host) {
  return /^(?:wiki|confluence|docs|kb)(?:[-.]|$)/i.test(host);
}

function isSameTenantConfluenceHost(urlHost, tenantHost) {
  if (!tenantHost || isForgeGatewayHost(tenantHost)) {
    return true;
  }
  if (urlHost === tenantHost) {
    return true;
  }
  // On `*.atlassian.net`, each tenant has a distinct `<site>.atlassian.net` subdomain
  if (tenantHost.endsWith('.atlassian.net') || urlHost.endsWith('.atlassian.net')) {
    return urlHost === tenantHost;
  }
  // On Enterprise Custom Domains, Jira (`jira.acme.com` / `jira.tools.acme.com`) and
  // Confluence (`docs.acme.com` / `wiki.tools.acme.com`) use separate subdomains under one org domain!
  return getOrgRegistrableDomain(urlHost) === getOrgRegistrableDomain(tenantHost);
}

export function extractConfluencePageIds({
  urls = [],
  remoteLinks = [],
  tenantHost = null,
} = {}) {
  const pageIds = new Set();
  const normalizedTenantHost = normalizeTenantHostname(tenantHost);

  const isAllowedUrlHost = (rawUrl, allowCustomDomain = false) => {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
      return { ok: false, pathAndQuery: '', allowBareConfluencePaths: false };
    }
    const trimmed = rawUrl.trim();
    if (trimmed.startsWith('/')) {
      return {
        ok: true,
        pathAndQuery: trimmed,
        allowBareConfluencePaths: true,
      };
    }
    try {
      const parsed = new URL(trimmed);
      const host = parsed.hostname.toLowerCase();
      if (isForgeGatewayHost(host)) {
        return { ok: false, pathAndQuery: '', allowBareConfluencePaths: false };
      }
      if (!isSameTenantConfluenceHost(host, normalizedTenantHost)) {
        return { ok: false, pathAndQuery: '', allowBareConfluencePaths: false };
      }
      const hasWikiPrefix = parsed.pathname.toLowerCase().startsWith('/wiki/');
      const isAtlassianHost = host.endsWith('.atlassian.net');
      if (!hasWikiPrefix && !isAtlassianHost && !allowCustomDomain && !normalizedTenantHost) {
        return { ok: false, pathAndQuery: '', allowBareConfluencePaths: false };
      }
      const allowBareConfluencePaths =
        hasWikiPrefix ||
        allowCustomDomain ||
        (Boolean(normalizedTenantHost) &&
          !isAtlassianHost &&
          (host === normalizedTenantHost || isDedicatedConfluenceSubdomain(host)));
      return {
        ok: true,
        pathAndQuery: `${parsed.pathname}${parsed.search}`,
        allowBareConfluencePaths,
      };
    } catch {
      return { ok: false, pathAndQuery: '', allowBareConfluencePaths: false };
    }
  };

  const tryParseUrl = (rawUrl, allowCustomDomain = false) => {
    const hostCheck = isAllowedUrlHost(rawUrl, allowCustomDomain);
    if (!hostCheck.ok) return false;
    const target = hostCheck.pathAndQuery;

    // `/spaces/<KEY>/pages/<ID>` is unambiguously a Confluence v2 Space Page path
    const spacePageMatch = target.match(
      /(?:\/wiki)?\/spaces\/[^/?#]+\/pages\/([0-9]{1,20})(?:[/?#]|$)/i
    );
    if (spacePageMatch) {
      pageIds.add(spacePageMatch[1]);
      return true;
    }
    // Bare `/pages/<ID>` or `/x/<TINY>` without `/wiki/` is only matched on dedicated Confluence custom domains or Confluence app links
    const directPageRegex = hostCheck.allowBareConfluencePaths
      ? /(?:\/wiki)?\/pages\/([0-9]{1,20})(?:[/?#]|$)/i
      : /\/wiki\/pages\/([0-9]{1,20})(?:[/?#]|$)/i;
    const directPageMatch = target.match(directPageRegex);
    if (directPageMatch) {
      pageIds.add(directPageMatch[1]);
      return true;
    }
    const tinyRegex = hostCheck.allowBareConfluencePaths
      ? /(?:\/wiki)?\/x\/([A-Za-z0-9_-]{1,12})(?:[/?#]|$)/
      : /\/wiki\/x\/([A-Za-z0-9_-]{1,12})(?:[/?#]|$)/;
    const tinyMatch = target.match(tinyRegex);
    if (tinyMatch) {
      const decoded = decodeConfluenceTinyLink(tinyMatch[1]);
      if (decoded) {
        pageIds.add(decoded);
        return true;
      }
    }
    if (
      target.toLowerCase().includes('/wiki/') ||
      target.toLowerCase().includes('viewpage.action') ||
      allowCustomDomain
    ) {
      const queryMatch = target.match(/[?&]pageId=([0-9]{1,20})(?:[&#]|$)/i);
      if (queryMatch) {
        pageIds.add(queryMatch[1]);
        return true;
      }
    }
    return false;
  };

  for (const u of urls) {
    tryParseUrl(u, false);
  }

  if (Array.isArray(remoteLinks)) {
    for (const rl of remoteLinks) {
      if (!rl || typeof rl !== 'object') continue;
      const isConfluenceAppLink =
        typeof rl.application?.type === 'string' &&
        rl.application.type.toLowerCase().includes('confluence');
      const hasObjectUrl = typeof rl.object?.url === 'string' && rl.object.url.trim().length > 0;
      if (hasObjectUrl && !isAllowedUrlHost(rl.object.url, isConfluenceAppLink).ok) {
        // Cross-site remote link (e.g. external vendor Confluence): skip BOTH object.url AND globalId!
        continue;
      }
      if (typeof rl.globalId === 'string') {
        const gidMatch = rl.globalId.match(/(?:^|[?&])pageId=([0-9]{1,20})(?:&|$)/i);
        if (gidMatch) pageIds.add(gidMatch[1]);
      }
      if (hasObjectUrl) {
        tryParseUrl(rl.object.url, isConfluenceAppLink);
      }
    }
  }

  return Array.from(pageIds).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
