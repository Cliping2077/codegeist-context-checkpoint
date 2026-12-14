// Structural Atlassian Document Format (ADF) & Markdown section-level fingerprint analyzer
// + automatic Confluence Cloud page link extractor.
// Stores ZERO plaintext prose in snapshots — only structural hashes and counts — while enabling
// exact live section/facet drift pinpointing (headings, checklists, code blocks, tables, links).
import { hashValue } from './checkpoint.mjs';

export const MAX_ADF_SECTIONS = 32;

function extractPlainText(node, acc = [], depth = 0) {
  if (!node || depth > 40) return acc;
  if (typeof node === 'string') {
    acc.push(node);
    return acc;
  }
  if (typeof node !== 'object') return acc;
  if (typeof node.text === 'string') {
    acc.push(node.text);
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

  // Inline / card URLs
  if (
    (type === 'inlineCard' || type === 'blockCard' || type === 'embedCard') &&
    typeof node.attrs?.url === 'string'
  ) {
    facets.urls.add(node.attrs.url.trim());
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

function analyzeMarkdownString(text) {
  const normalized = text.normalize('NFC').replace(/\r\n?/g, '\n');
  const lines = normalized.split('\n');
  const rawSections = [];
  let current = { level: 0, headingText: '(Preamble)', bodyLines: [] };

  const taskItems = [];
  const codeBlocks = [];
  const urls = new Set();
  let inFence = false;
  let fenceLang = '';
  let fenceLines = [];

  for (const line of lines) {
    const fenceMatch = line.match(/^```(\S*)\s*$/);
    if (fenceMatch) {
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

  if (current.level > 0 || current.bodyLines.some((l) => l.trim().length > 0)) {
    rawSections.push(current);
  }

  const sections = rawSections.slice(0, MAX_ADF_SECTIONS).map((sec, idx) => ({
    ordinal: idx,
    level: sec.level,
    headingText: sec.headingText,
    headingHash: hashValue(sec.headingText),
    bodyHash: hashValue(sec.bodyLines.join('\n').trim()),
    blockCount: sec.bodyLines.filter((l) => l.trim().length > 0).length,
  }));

  const sortedUrls = Array.from(urls).sort();
  return {
    sections,
    facets: {
      checklistCount: taskItems.length,
      checklistDoneCount: taskItems.filter((t) => t.state === 'DONE').length,
      checklistHash: hashValue(taskItems),
      codeBlockCount: codeBlocks.length,
      codeBlocksHash: hashValue(codeBlocks),
      tableCount: 0,
      tablesHash: hashValue([]),
      linkCount: sortedUrls.length,
      linksHash: hashValue(sortedUrls),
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
export function analyzeDescriptionStructure(description) {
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
    const md = analyzeMarkdownString(description);
    return {
      liveSections: md.sections.map((s) => ({
        ordinal: s.ordinal,
        level: s.level,
        headingText: s.headingText,
        headingHash: s.headingHash,
        bodyHash: s.bodyHash,
        blockCount: s.blockCount,
      })),
      profile: {
        sectionCount: md.sections.length,
        truncatedSections: false,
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
    const fallbackHash = hashValue(description);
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

  const rawSections = [];
  let current = { level: 0, headingText: '(Preamble)', bodyNodes: [] };

  for (const topNode of description.content) {
    collectFacetsFromAdfNode(topNode, globalFacets, 0);

    if (topNode && topNode.type === 'heading') {
      if (current.level > 0 || current.bodyNodes.length > 0) {
        rawSections.push(current);
      }
      const level = Number(topNode.attrs?.level) || 1;
      const headingText = extractPlainText(topNode).join(' ').replace(/\s+/g, ' ').trim() || '(Untitled heading)';
      current = {
        level,
        headingText,
        bodyNodes: [],
      };
    } else {
      current.bodyNodes.push(topNode);
    }
  }

  if (current.level > 0 || current.bodyNodes.length > 0) {
    rawSections.push(current);
  }

  const truncatedSections = rawSections.length > MAX_ADF_SECTIONS;
  const capped = rawSections.slice(0, MAX_ADF_SECTIONS);

  const liveSections = capped.map((sec, idx) => ({
    ordinal: idx,
    level: sec.level,
    headingText: sec.headingText,
    headingHash: hashValue(sec.headingText),
    bodyHash: hashValue(sec.bodyNodes),
    blockCount: sec.bodyNodes.length,
  }));

  const sortedUrls = Array.from(globalFacets.urls).sort();
  const facets = {
    checklistCount: globalFacets.taskItems.length,
    checklistDoneCount: globalFacets.taskItems.filter((t) => t.state === 'DONE').length,
    checklistHash: hashValue(globalFacets.taskItems),
    codeBlockCount: globalFacets.codeBlocks.length,
    codeBlocksHash: hashValue(globalFacets.codeBlocks),
    tableCount: globalFacets.tables.length,
    tablesHash: hashValue(globalFacets.tables),
    linkCount: sortedUrls.length,
    linksHash: hashValue(sortedUrls),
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
 * Extracts numeric Confluence Cloud page IDs from Jira Remote Links and embedded Confluence URLs.
 * Supports:
 * - Jira native Confluence remote links (`globalId` containing `pageId=12345`)
 * - Confluence Cloud URLs (`/wiki/spaces/<SPACE>/pages/<pageId>` or `/wiki/pages/viewpage.action?pageId=<pageId>`)
 */
export function extractConfluencePageIds({ urls = [], remoteLinks = [] } = {}) {
  const pageIds = new Set();

  const tryParseUrl = (rawUrl) => {
    if (typeof rawUrl !== 'string' || !rawUrl.includes('wiki')) return;
    const spacePageMatch = rawUrl.match(/\/wiki\/spaces\/[^/?#]+\/pages\/([0-9]{1,20})(?:[/?#]|$)/i);
    if (spacePageMatch) {
      pageIds.add(spacePageMatch[1]);
      return;
    }
    const directPageMatch = rawUrl.match(/\/wiki\/pages\/([0-9]{1,20})(?:[/?#]|$)/i);
    if (directPageMatch) {
      pageIds.add(directPageMatch[1]);
      return;
    }
    const queryMatch = rawUrl.match(/[?&]pageId=([0-9]{1,20})(?:[&#]|$)/i);
    if (queryMatch) {
      pageIds.add(queryMatch[1]);
    }
  };

  for (const u of urls) {
    tryParseUrl(u);
  }

  if (Array.isArray(remoteLinks)) {
    for (const rl of remoteLinks) {
      if (!rl || typeof rl !== 'object') continue;
      if (typeof rl.globalId === 'string') {
        const gidMatch = rl.globalId.match(/(?:^|[?&])pageId=([0-9]{1,20})(?:&|$)/i);
        if (gidMatch) pageIds.add(gidMatch[1]);
      }
      if (typeof rl.object?.url === 'string') {
        tryParseUrl(rl.object.url);
      }
    }
  }

  return Array.from(pageIds).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
