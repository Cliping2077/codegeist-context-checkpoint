'use strict';

(() => {
  const find = id => document.getElementById(id);
  if (typeof handoffRecord === 'undefined' || handoffRecord.rows?.length !== 10) {
    find('problem').hidden = false;
    return;
  }
  const rows = handoffRecord.rows;
  // Edition numbers come from the sequence in examples/handoff.mjs. The right
  // panel always reads its decision and supporting value from the recorded row.
  const scenes = [
    {
      title: 'A private draft belongs to Alice.',
      story: 'Alice saves a draft for herself. Bob sees no checkpoint. A protected transition needs a shared review.',
      marks: [3, null, null], proof: 'bob', label: 'Bob’s draft check',
    },
    {
      title: 'Both reviewers start on version 3.',
      story: 'Alice captures the coding requirements. Bob captures his review baseline. Both match the linked Confluence page.',
      marks: [3, 3, 3], proof: 'receipt', label: 'MCP receipt',
    },
    {
      title: 'Only the linked page changed.',
      story: 'The Jira issue stays the same. Confluence advances to version 4. Alice’s agent asks to replace her checkpoint.',
      marks: [4, 3, 3], proof: 'replaceViaMcp', label: 'MCP replacement',
    },
    {
      title: 'Another edit lands during review.',
      story: 'Alice reviews version 4. The page reaches version 5 before she confirms. The server keeps her original checkpoint.',
      marks: [5, 3, 3], proof: 'oldConfirmation', label: 'Old confirmation',
    },
    {
      title: 'Who can accept the change?',
      story: 'Bob can edit the issue but does not own Alice’s checkpoint. Alice owns it but just lost edit access. Both attempts fail.',
      marks: [5, 3, 3], proof: 'ownerWithoutEdit', label: 'Owner without edit access',
    },
    {
      title: 'Alice is up to date. Can the team proceed?',
      story: 'Alice accepted version 5 of the Confluence page. Bob’s review still covers version 3. Select Next to see what his approval changes.',
      marks: [5, 5, 3], proof: 'receipt', label: 'MCP receipt',
    },
    {
      title: 'Bob reviews the change. The gate opens.',
      story: 'Bob accepts version 5. The same receipt now passes. The original receipt stays stale and Alice’s private draft still needs review.',
      marks: [5, 5, 5], proof: 'receipt', label: 'Same MCP receipt',
    },
    {
      title: 'What can Eve see?',
      story: 'Eve can open the linked page but lacks access to the Jira issue. The Confluence byline leaves the work item out of her results.',
      unavailable: 'Restricted issue', proof: 'receipt', label: 'Eve’s MCP receipt check',
    },
    {
      title: 'Bob loses access to a source.',
      story: 'Jira returns a 403 when Bob requests remote links. Without that evidence the handler cannot check the requirements.',
      unavailable: 'Missing evidence', proof: 'receipt', label: 'MCP receipt',
    },
    {
      title: 'Access returns. Which edit can pass?',
      story: 'The saved issue matches both checkpoints. An attempt to change the summary during the transition still fails. Save and review edits separately.',
      marks: [5, 5, 5], proof: 'receipt', label: 'Same MCP receipt',
    },
  ];
  const describe = {
    NO_CHECKPOINT: 'No shared checkpoint exists yet.',
    LIVE_BASELINE_MATCHED: 'Both team checkpoints match the page.',
    PANEL_REVIEW_REQUIRED: 'A reviewer must accept the change in the issue panel.',
    RECHECK: 'The approved version changed. Open a fresh review.',
    REVIEW_OR_ACCESS_REQUIRED: 'An authorized reviewer must confirm the replacement.',
    ACTIVE_TEAM_LOCK_DRIFTED: 'One shared checkpoint still needs review.',
    CANNOT_VERIFY_LIVE_GRAPH: 'The caller cannot verify the required sources.',
  };
  const node = (tag, className, text) => {
    const item = document.createElement(tag);
    if (className) item.className = className;
    if (text !== undefined) item.textContent = text;
    return item;
  };
  function icon(id) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    const use = document.createElementNS(svg.namespaceURI, 'use');
    use.setAttribute('href', '#' + id);
    svg.setAttribute('aria-hidden', 'true');
    svg.append(use);
    return svg;
  }

  function diagram(scene, result) {
    const target = find('history');
    target.replaceChildren();
    if (!scene.marks) {
      find('current').textContent = scene.unavailable;
      const empty = node('div', 'unavailable');
      const restricted = result.visibleItems !== undefined;
      empty.append(icon('lock'),
        node('strong', '', restricted ? result.visibleItems + ' visible work items' : 'Remote links unavailable'),
        node('span', '', restricted ? 'No Jira key or title appears for Eve.' : 'Jira denied the read. Try again after access returns.'));
      target.append(empty);
      return;
    }

    const [current, alice, bob] = scene.marks;
    find('current').textContent = 'Linked page v' + current;
    const scale = node('div', 'scale');
    scale.setAttribute('aria-hidden', 'true');
    scale.append(node('span', 'scale-title', 'Reviewer'));
    for (const version of [3, 4, 5]) {
      scale.append(node('span', version === current ? 'tick now' : 'tick', 'v' + version));
    }
    target.append(scale);
    for (const [name, slot, version] of [['Alice', 'coding-agent', alice], ['Bob', 'pre-pr', bob]]) {
      const state = version === null ? 'empty' : version === current ? 'match' : 'behind';
      const outcome = { empty: 'Empty', match: 'Current', behind: 'Outdated' }[state];
      const line = node('div', 'lane ' + state);
      const person = node('div', 'person');
      person.append(node('strong', '', name), node('span', '', slot));
      const rail = node('div', 'rail');
      rail.setAttribute('aria-hidden', 'true');
      rail.dataset.current = current;
      if (version !== null) {
        rail.dataset.version = version;
        const pin = node('span', 'pin');
        pin.append(icon(state === 'match' ? 'check' : 'clock'));
        rail.append(pin);
      }
      const status = node('div', 'state', outcome);
      if (version !== null) status.prepend(node('span', 'sr-only', 'Version ' + version + '. '));
      line.append(person, rail, status);
      target.append(line);
    }
  }

  function verdict(scene, result) {
    const decision = result.transition ?? result.savedIssue;
    const state = decision === true ? 'allow' : decision === false ? 'deny' : 'none';
    const text = { allow: 'Allowed', deny: 'Blocked', none: 'Not run' }[state];
    const gate = find('gate');
    gate.dataset.state = state;
    gate.replaceChildren(icon({ allow: 'check', deny: 'stop', none: 'held' }[state]), text);
    find('gate-heading').textContent = result.savedIssue === undefined ? 'Jira workflow' : 'Saved issue transition';
    const code = result[scene.proof];
    let reason = describe[code];
    if (result.blockingSlot) reason = 'The ' + result.blockingSlot + ' checkpoint still needs review.';
    if (result.withPendingEdit === false) reason = 'The attempt with a pending edit was blocked.';
    find('reason').textContent = reason;
    find('proof-label').textContent = scene.label;
    find('proof-value').textContent = code;
    find('raw').textContent = JSON.stringify(result, null, 2);
    return text;
  }

  const last = rows.length - 1;
  const fromLocation = () => {
    const match = /^#step-(10|[1-9])$/.exec(location.hash);
    return match ? Number(match[1]) - 1 : 5;
  };
  let current = fromLocation();
  const buttons = scenes.map((scene, index) => {
    const step = node('button', 'jump', index + 1);
    step.type = 'button';
    step.title = scene.title;
    step.setAttribute('aria-label', 'Step ' + (index + 1) + '. ' + scene.title);
    step.addEventListener('click', () => move(index));
    find('steps').append(step);
    return step;
  });

  function move(index, setLink = true) {
    current = Math.max(0, Math.min(last, index));
    const scene = scenes[current];
    const row = rows[current];
    const position = 'Step ' + (current + 1) + ' of ' + rows.length;
    find('title').textContent = scene.title;
    find('story').textContent = scene.story;
    find('position').textContent = position;
    find('prev').disabled = current === 0;
    find('advance-label').textContent = current === last ? 'Restart' : 'Next';
    buttons.forEach((button, i) => {
      if (i === current) button.setAttribute('aria-current', 'step');
      else button.removeAttribute('aria-current');
    });
    diagram(scene, row);
    const outcome = verdict(scene, row);
    find('live').textContent = [position, scene.title, scene.story, 'Workflow ' + outcome, find('reason').textContent].join(' ');
    if (setLink) {
      const hash = '#step-' + (current + 1);
      try { history.replaceState(null, '', hash); }
      catch { location.hash = hash; }
    }
  }
  find('prev').addEventListener('click', () => move(current - 1));
  find('advance').addEventListener('click', () => move(current === last ? 0 : current + 1));
  find('reset').addEventListener('click', () => move(0));
  window.addEventListener('hashchange', () => move(fromLocation(), false));
  window.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || event.defaultPrevented) return;
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    move(current + (event.key === 'ArrowLeft' ? -1 : 1));
    if (event.target.classList.contains('jump')) buttons[current].focus();
  });
  move(current, false);
  find('experience').hidden = false;
})();
