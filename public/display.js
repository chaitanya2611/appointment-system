const connection = document.querySelector('#connection');
const label = document.querySelector('#screen-label');
const number = document.querySelector('#screen-number');
const name = document.querySelector('#screen-name');
const status = document.querySelector('#screen-status');
const count = document.querySelector('#waiting-count');
const sound = document.querySelector('#sound');
let audio;
let soundEnabled = false;
let receivedSnapshot = false;
let lastTicket;

function chime() {
  if (!soundEnabled || audio?.state !== 'running') return;
  const start = audio.currentTime;
  [660, 880].forEach((frequency, index) => {
    const tone = audio.createOscillator();
    const volume = audio.createGain();
    const at = start + index * 0.19;
    tone.type = 'sine';
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(0.0001, at);
    volume.gain.exponentialRampToValueAtTime(0.18, at + 0.025);
    volume.gain.exponentialRampToValueAtTime(0.0001, at + 0.24);
    tone.connect(volume).connect(audio.destination);
    tone.start(at);
    tone.stop(at + 0.25);
  });
}

sound.addEventListener('click', async () => {
  sound.disabled = true;
  try {
    if (soundEnabled) {
      soundEnabled = false;
    } else {
      audio ??= new AudioContext();
      await audio.resume();
      soundEnabled = audio.state === 'running';
    }
    sound.textContent = soundEnabled ? 'Mute sound' : 'Enable sound';
    sound.setAttribute('aria-pressed', String(soundEnabled));
  } catch {
    sound.textContent = 'Sound unavailable';
    return;
  }
  sound.disabled = false;
});

function render({ latest, waiting }) {
  count.textContent = waiting + ' waiting';
  number.hidden = !latest;
  status.hidden = !latest;
  if (!latest) {
    label.textContent = 'Appointment queue';
    name.textContent = 'Waiting for the next call';
  } else {
    const called = latest.status === 'Called';
    label.textContent = called ? 'Now calling' : 'Last appointment';
    number.textContent = latest.number;
    name.textContent = latest.name;
    status.textContent = latest.status;
    status.dataset.status = latest.status;
    if (receivedSnapshot && called && lastTicket !== latest.number) chime();
  }
  lastTicket = latest?.number;
  receivedSnapshot = true;
}

const events = new EventSource('/api/events');
events.onopen = () => {
  connection.dataset.live = 'true';
  connection.textContent = 'Live';
};
events.onerror = () => {
  connection.dataset.live = 'false';
  connection.textContent = 'Reconnecting';
  if (!receivedSnapshot) name.textContent = 'Waiting for a connection…';
};
events.onmessage = event => render(JSON.parse(event.data));
