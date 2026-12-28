/* Public feedback form: calls the same no-auth MCP tool agents use (submit_feedback). */
(function () {
  'use strict';
  var ENDPOINT = 'https://api.quizgate.app/mcp';
  var form = document.getElementById('feedbackForm');
  if (!form) return;
  var sending = false;
  var status = document.getElementById('fbStatus');
  var button = document.getElementById('fbSubmit');
  var counter = document.getElementById('fbCount');
  var message = document.getElementById('fbMessage');

  function field(name) { return form.elements[name]; }

  // Prefill from links such as /support?kind=content_error&curriculum=first-access&question=fa.k.1#feedback
  var q = new URLSearchParams(location.search);
  var kind = q.get('kind');
  var curriculumFromLink = (q.get('curriculum') || '').slice(0, 80);
  var questionFromLink = (q.get('question') || '').slice(0, 80);
  var versionFromLink = Number(q.get('version'));
  var configFromLink = (q.get('config') || '').slice(0, 80);
  var kindSelect = field('kind');
  if (Array.from(kindSelect.options).some(function (option) { return option.value === kind; })) {
    kindSelect.value = kind;
  } else if (curriculumFromLink || questionFromLink) {
    kindSelect.value = 'content_error';
  }
  field('curriculum_id').value = curriculumFromLink;
  field('question_id').value = questionFromLink;
  if (questionFromLink) field('area').value = 'question';
  else if (curriculumFromLink) field('area').value = 'curriculum';
  var chatMessage = q.get('chat_message') || '';
  if (/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(chatMessage)) {
    field('area').value = 'site';
    message.value = 'Report of QuizGate help message ' + chatMessage + '\n';
  }
  function updateCount() { counter.textContent = message.value.length + ' / 1000'; }
  message.addEventListener('input', function () {
    message.setCustomValidity('');
    updateCount();
  });
  updateCount();

  function setStatus(text, ok) {
    status.textContent = text;
    status.className = 'fb-status ' + (ok ? 'ok' : 'err');
  }

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    if (sending) return;
    var text = message.value.trim();
    if (text.length < 3) {
      message.setCustomValidity('Describe the change in at least three characters.');
      message.reportValidity();
      return;
    }
    var curriculum = field('curriculum_id').value.trim();
    var question = field('question_id').value.trim();
    var target = {};
    if (question) { target.type = 'question'; target.question_id = question; }
    else if (curriculum) target.type = 'curriculum';
    else target.type = field('area').value || 'other';
    if (curriculum) {
      target.curriculum_id = curriculum;
      if (curriculum === curriculumFromLink) {
        if (Number.isSafeInteger(versionFromLink) && versionFromLink > 0) {
          target.curriculum_version = versionFromLink;
        }
        if (configFromLink && question && question === questionFromLink) {
          target.configuration_id = configFromLink;
        }
      }
    }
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

    sending = true;
    button.setAttribute('aria-disabled', 'true');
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
          : 'Thank you. Feedback received as ' + out.id + '.', true);
        form.reset();
        updateCount();
      } else if (r.status === 429) {
        var seconds = Number((out && out.retry_after_secs) || r.retry);
        var wait = seconds > 0 ? seconds + (seconds === 1 ? ' second' : ' seconds') : 'a minute';
        setStatus('Too many messages right now. Please try again in ' + wait + '.', false);
      } else {
        var errors = {
          question_id_required: 'Enter the question ID from the curriculum page.',
          curriculum_id_required: 'Enter the curriculum ID from the curriculum page.',
          message_required: 'Describe the change in at least three characters.'
        };
        var error = out && out.error;
        setStatus(errors[error] || 'Could not send feedback. Try again or email support@clevertree.net.', false);
        if (error === 'question_id_required') field('question_id').focus();
        if (error === 'curriculum_id_required') field('curriculum_id').focus();
        if (error === 'message_required') message.focus();
      }
    }).catch(function () {
      setStatus('Could not reach QuizGate. Check your connection and try again, or email support@clevertree.net.', false);
    }).finally(function () {
      sending = false;
      button.removeAttribute('aria-disabled');
    });
  });
  button.disabled = false;
}());
