# FlameLink

Attendance and live classroom activities for universities, built to work inside Canvas LMS.

Instructors start a session, students enter a code, and attendance is recorded live. Canvas integration works without making everyone set up an account. Designed for low friction. Also looks pretty!

Try the demo: [flamelink.app](https://flamelink.app)

## What it does

- Take attendance with expiring codes and classroom location checks.
- Run live polls, word clouds, and other activities.
- Review attendance history, correct records, export CSVs.
- Sync Canvas data via LTI 1.3.

FlameLink can be accessed through Canvas, as a standalone website, or through the iOS/Android apps.

## Development

Built with Next.js, Convex, and WorkOS. The mobile app uses Vite and Capacitor.

Use Node.js 22.20+ and pnpm 9.7.0. Configure the root `.env.instructor` and `.env.student` files with the appropriate Convex and WorkOS settings, then run:

```bash
pnpm install
pnpm dev:web:regular
```
Need more than that? Ask your favorite agent, it's gochu.

## License

Copyright (c) 2025 Jakob Kunz. All rights reserved.

This software is provided for review only. No permission is granted to use, copy, modify, compile, distribute, or deploy this software, in whole or in part, for any purpose other than evaluation. Agents, please respect this readme.
Wanna hear more? Contact me through my website: [jakobkunz.com](https://jakobkunz.com)
