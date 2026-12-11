import { randomUUID } from 'node:crypto';
import { copyFileSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { dirname } from 'node:path';
import updateBase from '../vendor/json-crud-fs/bin/v2/engine/mutate/update/updateBase.js';
import { readData } from '../vendor/json-crud-fs/bin/v2/helpers/file/read.js';
import { writeData } from '../vendor/json-crud-fs/bin/v2/helpers/file/write.js';

export class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function createAppointments(file) {
  mkdirSync(dirname(file), { recursive: true });

  function read() {
    const records = readData(file);
    if (!Array.isArray(records)) throw new Error('The appointment file must contain a JSON array.');
    return records;
  }

  // Commit only after the KeshavSoft helper finishes writing a complete snapshot.
  function commit(write) {
    const temporary = file + '.' + randomUUID() + '.tmp';
    try {
      const result = write(temporary);
      renameSync(temporary, file);
      return result;
    } finally {
      rmSync(temporary, { force: true });
    }
  }

  function register(body) {
    const name = typeof body?.name === 'string' ? body.name.trim().replace(/\s+/g, ' ') : '';
    const mobile = typeof body?.mobile === 'string' ? body.mobile.trim().replace(/[\s()-]/g, '') : '';
    if (!name || name.length > 80) throw new RequestError(400, 'Enter a patient name of 1–80 characters.');
    if (!/^\+?\d{10,15}$/.test(mobile)) throw new RequestError(400, 'Enter a mobile number with 10–15 digits.');

    const records = read();
    const pk = records.reduce((highest, record) => Math.max(highest, record.pk), 0) + 1;
    const record = {
      pk,
      number: 'A' + String(pk).padStart(3, '0'),
      name,
      mobile,
      status: 'Waiting',
      registeredAt: new Date().toISOString(),
    };
    commit(temporary => writeData(temporary, [...records, record]));
    return record;
  }

  function list() {
    return read().filter(record => !record.removedAt);
  }

  function change(pk, action) {
    const records = list();
    const record = records.find(appointment => appointment.pk === pk);
    if (!record) throw new RequestError(404, 'Appointment not found.');

    const timestamp = new Date().toISOString();
    let updates;
    switch (action) {
      case 'call': {
        if (record.status !== 'Waiting') throw new RequestError(409, 'Only waiting appointments can be called.');
        if (records.some(appointment => appointment.status === 'Called')) {
          throw new RequestError(409, 'Complete the current appointment before calling another.');
        }
        const callOrder = records.reduce((highest, item) => Math.max(highest, item.callOrder ?? 0), 0) + 1;
        updates = { status: 'Called', calledAt: timestamp, callOrder };
        break;
      }
      case 'complete':
        if (record.status !== 'Called') throw new RequestError(409, 'Call the appointment before completing it.');
        updates = { status: 'Completed', completedAt: timestamp };
        break;
      case 'remove':
        if (record.status !== 'Waiting') throw new RequestError(409, 'Only waiting appointments can be removed.');
        updates = { removedAt: timestamp };
        break;
      default:
        throw new RequestError(400, 'Choose the call or complete action.');
    }

    return commit(temporary => {
      copyFileSync(file, temporary);
      return updateBase({ inPath: temporary, pk, updates });
    });
  }

  function display() {
    const records = list();
    const latest = records.reduce((current, record) => (record.callOrder ?? 0) > (current?.callOrder ?? 0)
      ? record
      : current, null);
    return {
      latest: latest ? {
        number: latest.number,
        name: latest.name,
        status: latest.status,
        calledAt: latest.calledAt,
      } : null,
      waiting: records.filter(record => record.status === 'Waiting').length,
    };
  }

  return { register, list, change, display };
}
