# Appointment Desk

A small appointment queue with a registration desk and a separate waiting-room display.

## Run locally

Requires Node.js 20 or later. There are no dependencies to install.

    npm start

| Screen | URL |
| --- | --- |
| Registration and doctor queue | http://127.0.0.1:3000/ |
| Waiting-room display | http://127.0.0.1:3000/display |

Open both screens. Register a patient on the desk screen, then click **Call** next to the ticket. The display shows the ticket and patient name. Click **Complete** to close the appointment and call the next patient. **Remove** takes an accidental registration out of the waiting queue.

Click **Enable sound** on each display to hear a chime on new calls. The browser needs a click before it can play audio. Opening or refreshing a display restores the latest call without replaying its chime.

## How it works

- **Browser** — The desk sends requests to the Node.js server. The display subscribes to Server-Sent Events, so it updates immediately on the same connection. Each new connection receives the latest snapshot.
- **Server** — [src/server.js](src/server.js) serves both pages and handles registration, listing, updates and removal. The display feed contains the latest called patient's ticket, name, status, call time and total waiting count.
- **Storage** — [src/appointments.js](src/appointments.js) keeps appointments in data/appointments.json. It uses KeshavSoft's file helpers and writes to a temporary file before replacing the main file. A single server process handles one change at a time. Ticket numbers are sequential and removed numbers stay reserved. Appointments go from **Waiting** to **Called** to **Completed**, with one active call at a time.

## KeshavSoft components

| Source | Files used |
| --- | --- |
| [KeshavSoft / json-crud-fs](https://github.com/keshavsoft/json-crud-fs/tree/6ae6146ba70a53bd7e160a63ee1ee4f977ea2d02) | readData and writeData for JSON storage, updateBase for status changes and removal |

The project includes these three upstream files and their MIT license under [vendor/json-crud-fs](vendor/json-crud-fs). The imports use the upstream files directly because the package entry point is a CLI scaffold. No other packages are used.

## Tests and screenshots

    npm test

The tests cover invalid inputs, concurrent registrations and calls, ticket numbering after removal, two live display connections and recovery from the JSON file.

- [Registration and doctor queue](screenshots/doctor.png)
- [Waiting-room display](screenshots/display.png)

The server runs on loopback by default. For a demo on multiple devices, set HOST to 0.0.0.0 and open the display using the host computer's LAN address. Use one server process per data file. This demo has no staff sign-in. Use sample data and a trusted network.
