/* Public feedback form: calls the same no-auth MCP tool agents use (submit_feedback). */
(function () {
  'use strict';
  var ENDPOINT = 'https://api.quizgate.app/mcp';
  var form = document.getElementById('feedbackForm');
  if (!form) return;
  var status = document.getElementById('fbStatus');
  var button = document.getElementById('fbSubmit');
  var counter = document.getElementById('fbCount');
  var message = document.getElementById('fbMessage');

  function field(name) { return form.elements[name]; }

  // Prefill from links such as /support?kind=content_error&curriculum=first-access&question=fa.k.1#feedback
  var q = new URLSearchParams(location.search);
  var kind = q.get('kind');
  if (kind && field('kind')) field('kind').value = kind;
  if (q.get('curriculum')) field('curriculum_id').value = q.get('curriculum').slice(0, 80);
  if (q.get('question')) field('question_id').value = q.get('question').slice(0, 80);
  if (q.get('curriculum') || q.get('question')) {
    if (!q.get('kind')) field('kind').value = 'content_error';
  }
  function updateCount() { counter.textContent = message.value.length + ' / 1000'; }
  message.addEventListener('input', updateCount);
  updateCount();

  function setStatus(text, ok) {
    status.textContent = text;
    status.className = 'fb-status ' + (ok ? 'ok' : 'err');
  }

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var text = message.value.trim();
    if (text.length < 3) { setStatus('Please describe the change you suggest.', false); message.focus(); return; }
    var curriculum = field('curriculum_id').value.trim();
    var question = field('question_id').value.trim();
    var target = {};
    if (question) { target.type = 'question'; target.question_id = question; }
    else if (curriculum) target.type = 'curriculum';
    else target.type = field('area').value || 'other';
    if (curriculum) target.curriculum_id = curriculum;
    if (target.type === 'app' || target.type === 'site') {
      var screen = field('screen').value.trim();
      if (screen) target.screen = screen;
    }
    var args = {
      message: text,
      kind: field('kind').value,
      target: target,
      source: 'web',
      website: field('website').value // honeypot: stays empty for people
    };
    var contact = field('contact').value.trim();
    if (contact) args.contact = contact;

    button.disabled = true;
    setStatus('Sending…', true);
    fetch(ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0', id: 1, method: 'tools/call',
        params: { name: 'submit_feedback', arguments: args }
      })
    }).then(function (res) {
      var retry = res.headers.get('retry-after');
      return res.json().then(function (j) { return { status: res.status, body: j, retry: retry }; });
    }).then(function (r) {
      var out = r.body && r.body.result && r.body.result.structuredContent;
      if (out && out.ok) {
        setStatus(out.duplicate
          ? 'We already have this one (' + out.id + '). Thank you.'
          : 'Thank you. Received as ' + out.id + ' and posted to #quizgate-feedback.', true);
        form.reset();
        updateCount();
      } else if (r.status === 429) {
        setStatus('Too many messages right now. Please try again in ' + (r.retry || 'a minute') + ' seconds.', false);
      } else {
        var why = out && out.error ? out.error.replace(/_/g, ' ') : 'try again later';
        setStatus('Could not send: ' + why + '.', false);
      }
    }).catch(function () {
      setStatus('Could not reach QuizGate. Check your connection and try again, or email support@clevertree.net.', false);
    }).then(function () { button.disabled = false; });
  });
}());
