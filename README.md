<p align="center">
  <img src="extension/icons/logo.png" width="104" alt="Momonga">
</p>

<h1 align="center">Unthread</h1>

<p align="center">Unsend your own messages in one Instagram conversation, starting from the message you choose.</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#screenshots">Screenshots</a> ·
  <a href="#use-unthread">Usage</a>
</p>

## Install

1. Clone this repository or use **Code → Download ZIP** on GitHub and extract it.
2. Open `chrome://extensions` in desktop Chrome and enable **Developer mode**.
3. Click **Load unpacked** and select the [extension](extension/) folder containing `manifest.json`.
4. Pin **Unthread** from Chrome’s Extensions menu. Keep the folder in place.

No build or Node.js installation is needed to use the extension. To update, stop any active run, update the files in place, then click the reload icon for Unthread at `chrome://extensions`.

## Screenshots

<table>
  <tr>
    <th>Fixed delay</th>
    <th>Random delay and message limit</th>
  </tr>
  <tr>
    <td valign="top"><img src="docs/screenshots/fixed.png" width="360" alt="All from here with a fixed three-second delay"></td>
    <td valign="top"><img src="docs/screenshots/random.png" width="360" alt="Limit of three messages with a random delay of two to five seconds"></td>
  </tr>
  <tr>
    <th>Review</th>
    <th>Progress</th>
  </tr>
  <tr>
    <td valign="top"><img src="docs/screenshots/review.png" width="360" alt="Confirmation showing the selected chat, range, delay and irreversible action"></td>
    <td valign="top"><img src="docs/screenshots/progress.png" width="360" alt="Live counts for unsent messages, checked menus and unrecognized rows, with a Stop button"></td>
  </tr>
</table>

## Use Unthread

> [!WARNING]
> **Unsending removes a message for everyone and cannot be undone.** Other people may already have seen or saved it. Check the conversation and starting position before confirming.

1. Open one conversation in your [Instagram inbox](https://www.instagram.com/direct/inbox/) in a full tab. Use Instagram’s English interface.
2. Scroll until your starting message is the **lowest visible message**. Partially visible messages count. Keep any newer messages you want to retain entirely below the chat window. For the whole conversation, start at the bottom.
3. Open Unthread and check the chat name and thread ID. Choose the range and delay, then click **Review**.
4. Confirm the run and leave the DM tab open. You can close the popup, switch tabs or minimize Chrome.
5. To cancel, click **Stop** in the popup or on the page, or press **Esc** in the chat. An action already submitted can still finish.

| Setting | Behavior |
| --- | --- |
| **All from here** | Work upward from the starting position with no message limit. |
| **Set a limit** | Stop after 1 to 10,000 verified removals across all passes. |
| **Fixed** | Use the same delay after each removal. The default is 3 seconds. |
| **Random** | Pick a new delay between Min and Max after each removal. The default range is 2 to 5 seconds. |

Both delay modes accept 0 to 60 seconds in 0.1-second steps. Instagram processing and Chrome background throttling can add time.
