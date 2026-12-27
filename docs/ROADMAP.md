# Roadmap

What is left to do in Tiza, and what each step needs.

## Pending

- [ ] **Try it with the tablet:** the two buttons (eraser and undo) and how closely the ink follows
      the pen.
- [ ] **Keep the boards on a self-hosted server.** The app already talks to its storage over HTTP, so
      the same server can run there.
- [ ] **Share a board with a link**, as a read-only web page. It depends on the previous one.
- [ ] **Windows version.** Python and Qt are available there, but it has not been tried yet. It
      needs an installer or an `.exe`, a way to add it to the start menu, and checking that two
      copies cannot share a port.
- [ ] **Share boards between Linux and Windows** on the same computer, until there is a server.
- [ ] **Publish releases automatically** from the changelog.

## Before the server leaves this computer

Right now it only accepts connections from the computer it runs on, and it has **no passwords**.
Opening it to a network needs, first:

1. Accounts and HTTPS.
2. Shared links with a key that cannot be guessed and that can be revoked.
3. Working offline: keep writing if the network goes down, and synchronize afterwards.

## Done

Everything that is already done is in the [changelog](../CHANGELOG.md).
