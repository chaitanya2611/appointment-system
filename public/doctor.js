const form = document.querySelector('#register-form');
const registerMessage = document.querySelector('#register-message');
const queueMessage = document.querySelector('#queue-message');
const queueBody = document.querySelector('#queue-body');
const queueCount = document.querySelector('#queue-count');
const queueEmpty = document.querySelector('#queue-empty');
const connection = document.querySelector('#connection');
let appointments = [];
let writing = false;
let fetchId = 0;

async function request(url, method = 'GET', body) {
  const options = { method };
  if (body !== undefined) {
    options.headers = { 'Content-Type': 'application/json' };
    options.body = JSON.stringify(body);
  }
  const response = await fetch(url, options);
  if (response.status === 204) return;
  const result = await response.json();
  if (!response.ok) throw new Error(result.error);
  return result;
}

function message(element, content = '', error = false) {
  element.textContent = content;
  element.dataset.error = error;
  if (element === queueMessage) element.hidden = !content;
}

function actionButton(label, action, pk, disabled = false) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = action === 'remove' ? 'button text-button' : 'button secondary';
  button.textContent = label;
  button.dataset.action = action;
  button.dataset.pk = pk;
  button.disabled = writing || disabled;
  return button;
}

function render() {
  const called = appointments.some(appointment => appointment.status === 'Called');
  const waiting = appointments.filter(appointment => appointment.status === 'Waiting').length;
  const completed = appointments.filter(appointment => appointment.status === 'Completed').length;
  queueCount.textContent = waiting + ' waiting · ' + Number(called) + ' called · ' + completed + ' completed';
  queueEmpty.hidden = appointments.length > 0;

  const rows = appointments.map(appointment => {
    const row = document.createElement('tr');
    row.dataset.status = appointment.status;
    row.insertCell().textContent = appointment.number;

    const patient = row.insertCell();
    patient.textContent = appointment.name;
    const mobile = document.createElement('small');
    mobile.textContent = appointment.mobile;
    patient.append(mobile);

    const status = document.createElement('span');
    status.className = 'status';
    status.textContent = appointment.status;
    row.insertCell().append(status);

    const actions = row.insertCell();
    if (appointment.status === 'Waiting') {
      const call = actionButton('Call', 'call', appointment.pk, called);
      if (called) call.title = 'Complete the current appointment first';
      actions.append(call, actionButton('Remove', 'remove', appointment.pk));
    } else if (appointment.status === 'Called') {
      actions.append(actionButton('Complete', 'complete', appointment.pk));
    } else {
      actions.textContent = '—';
    }
    return row;
  });
  queueBody.replaceChildren(...rows);
}

async function refresh() {
  const id = ++fetchId;
  try {
    const records = await request('/api/appointments');
    if (id !== fetchId) return;
    appointments = records;
    render();
  } catch (error) {
    if (id === fetchId) queueCount.textContent = 'Could not load appointments. ' + error.message;
  }
}

function setWriting(value) {
  writing = value;
  form.querySelector('button').disabled = value;
  for (const button of queueBody.querySelectorAll('button')) {
    button.disabled = value || (button.dataset.action === 'call' && appointments.some(record => record.status === 'Called'));
  }
}

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (writing) return;
  const fields = Object.fromEntries(new FormData(form));
  setWriting(true);
  message(registerMessage);
  try {
    const appointment = await request('/api/appointments', 'POST', fields);
    form.reset();
    form.elements.name.focus();
    message(registerMessage, 'Registered ' + appointment.name + ' · Ticket ' + appointment.number);
    await refresh();
  } catch (error) {
    message(registerMessage, error.message, true);
  } finally {
    setWriting(false);
  }
});

queueBody.addEventListener('click', async event => {
  const button = event.target.closest('button[data-action]');
  if (!button || writing) return;
  const { pk, action } = button.dataset;
  if (action === 'remove' && !window.confirm('Remove this waiting appointment from the queue?')) return;

  message(queueMessage);
  setWriting(true);
  try {
    const url = '/api/appointments/' + pk;
    if (action === 'remove') await request(url, 'DELETE');
    else await request(url, 'PATCH', { action });
  } catch (error) {
    message(queueMessage, error.message, true);
  } finally {
    await refresh();
    setWriting(false);
  }
});

const events = new EventSource('/api/events');
events.onopen = () => {
  connection.dataset.live = 'true';
  connection.textContent = 'Live';
};
events.onerror = () => {
  connection.dataset.live = 'false';
  connection.textContent = 'Reconnecting';
};
events.onmessage = () => { if (!writing) refresh(); };
refresh();
