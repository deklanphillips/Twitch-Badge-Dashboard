const badgeGrid = document.getElementById("badgeGrid");
const statusMessage = document.getElementById("statusMessage");
const channelForm = document.getElementById("channelForm");
const channelInput = document.getElementById("channelInput");
const channelHeading = document.getElementById("channelHeading");
const quickChannels = document.getElementById("quickChannels");

const SUGGESTED_CHANNELS = ["ishowspeed", "kaicenat", "xqc", "gamesdonequick", "pokimane", "bigbeno03", "missionaryjorbo", "officialdmo", "jackeydavis", "angryginge13", "coreydarbo"];

function showStatus(text) {
  statusMessage.textContent = text;
  statusMessage.hidden = !text;
}

function selectChannel(login) {
  channelInput.value = login;
  history.replaceState(null, "", `?channel=${encodeURIComponent(login)}`);
  loadChannel(login);
}

// A channel we haven't pre-downloaded: explain it and link the ones we have.
function showUnavailable(login) {
  statusMessage.replaceChildren(`We don't have @${login}'s badges yet. Try one of these channels: `);
  SUGGESTED_CHANNELS.forEach((ch, i) => {
    const link = document.createElement("a");
    link.href = `?channel=${encodeURIComponent(ch)}`;
    link.className = "detail-link";
    link.textContent = ch;
    link.addEventListener("click", (e) => {
      e.preventDefault();
      selectChannel(ch);
    });
    statusMessage.append(link, i < SUGGESTED_CHANNELS.length - 1 ? ", " : ".");
  });
  statusMessage.hidden = false;
}

function renderBadgeSets(sets, displayName) {
  badgeGrid.replaceChildren();
  channelHeading.hidden = false;
  channelHeading.textContent = `@${displayName}`;
  if (!sets.length) {
    showStatus(`@${displayName} has no custom channel badges.`);
    return;
  }
  showStatus("");
  for (const set of sets) {
    for (const version of set.versions) {
      const tile = document.createElement("article");
      tile.className = "badge-tile";
      const img = document.createElement("img");
      img.src = version.image_url_4x || version.image_url_2x || version.image_url_1x;
      img.alt = version.title || set.set_id;
      img.loading = "lazy";
      const name = document.createElement("p");
      name.className = "badge-title";
      name.textContent = version.title || set.set_id;
      const setLabel = document.createElement("p");
      setLabel.className = "badge-set";
      setLabel.textContent = set.set_id === "subscriber" ? "Subscriber badge" : set.set_id === "bits" ? "Bits badge" : set.set_id;
      tile.append(img, name, setLabel);
      badgeGrid.append(tile);
    }
  }
}

async function loadChannel(login) {
  showStatus(`Loading @${login}'s badges…`);
  channelHeading.hidden = true;
  badgeGrid.replaceChildren();
  try {
    const data = await twitchData(
      `/api/badges/channel?login=${encodeURIComponent(login)}`,
      `/api/channel-badges/${encodeURIComponent(login)}.json`
    );
    renderBadgeSets(data.data, data.user ? data.user.display_name : login);
  } catch (err) {
    // Only the suggested channels are pre-downloaded; anything else is a miss,
    // not a broken page, so say so and offer the ones that work.
    if (err.message.includes("404") || !SUGGESTED_CHANNELS.includes(login)) {
      showUnavailable(login);
    } else {
      showStatus("Couldn't load badges right now. Please try again in a moment.");
    }
  }
}

channelForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const login = channelInput.value.trim().toLowerCase().replace(/^@/, "");
  if (login) {
    history.replaceState(null, "", `?channel=${encodeURIComponent(login)}`);
    loadChannel(login);
  }
});

for (const ch of SUGGESTED_CHANNELS) {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "quick-chip";
  btn.textContent = ch;
  btn.addEventListener("click", () => selectChannel(ch));
  quickChannels.append(btn);
}

const initialChannel = new URLSearchParams(location.search).get("channel");
if (initialChannel) {
  channelInput.value = initialChannel;
  loadChannel(initialChannel.toLowerCase());
}
