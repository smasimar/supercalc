// enemies/tags.js — faction and subfaction tags with colors and icons
// Icons: the Helldivers wiki (https://helldivers.wiki.gg/wiki/Factions), see NOTICE.
// Colors: sampled from the faction icons. A subfaction uses the color of its faction.
const ICON_DIR = './assets/icons/';

export const FACTION_STYLES = {
  Terminid: { color: '#ffb901', icon: 'terminid.svg' },
  Automaton: { color: '#ff6161', icon: 'automaton.svg' },
  Illuminate: { color: '#cd8aea', icon: 'illuminate.svg' }
};

// Subfactions with no icon of their own (Botnet Squadron) show the faction icon.
export const SUBFACTION_ICONS = {
  'Appropriators': 'appropriators.svg',
  'Caustic Strain': 'caustic-strain.svg',
  'Cyborg Legion': 'cyborg-legion.svg',
  'Incineration Corps': 'incineration-corps.svg',
  'Jet Brigade': 'jet-brigade.svg',
  'Mindless Masses': 'mindless-masses.svg',
  'Noxious Strain': 'noxious-strain.svg',
  'Predator Strain': 'predator-strain.svg',
  'Rupture Strain': 'rupture-strain.svg',
  'Spore Burst Strain': 'spore-burst-strain.svg',
  'Vote Snatchers': 'vote-snatchers.svg'
};

// Size class icons: 1 to 4 bars (own drawings, not from the wiki)
export function sizeIconSrc(size) {
  return size ? `${ICON_DIR}size-${size.toLowerCase()}.svg` : null;
}

export function tagStyle(faction, subfaction = null) {
  const style = FACTION_STYLES[faction];
  const icon = (subfaction && SUBFACTION_ICONS[subfaction]) || style?.icon;
  return { color: style?.color || null, iconSrc: icon ? ICON_DIR + icon : null };
}

// The icon is a CSS mask, so it takes the tag color.
export function createIcon(src) {
  const icon = document.createElement('span');
  icon.className = 'tag-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.style.setProperty('--icon', `url("${src}")`);
  return icon;
}

// Fill an element (tag or chip) with icon + text, in the faction color.
export function decorateTag(el, text, faction, subfaction = null) {
  const { color, iconSrc } = tagStyle(faction, subfaction);
  el.textContent = '';
  if (color) el.style.setProperty('--tag-color', color);
  if (iconSrc) el.appendChild(createIcon(iconSrc));
  el.appendChild(document.createTextNode(text));
  el.classList.add('faction-tag');
  return el;
}
