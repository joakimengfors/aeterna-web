// ========================================
// Player Panel (Left sidebar - all players)
// ========================================

import type { GameState } from '../game/GameState';
import type { ElementalType, ActionId } from '../game/types';
import { getActionsForElemental } from '../game/types';
import { WIND_DIRECTIONS } from '../game/HexGrid';

const HUNT_CHAIN: Record<ElementalType, ElementalType | null> = {
  earth: 'water',
  water: 'fire',
  fire: 'earth',
  aeterna: null,
  air: null,
};

// 2v2 variant: Water + Earth hunt Fire; Fire hunts Earth
const TEAM_HUNT_CHAIN: Record<ElementalType, ElementalType | null> = {
  earth: 'fire',
  water: 'fire',
  fire: 'earth',
  aeterna: null,
  air: null,
};

const TEAM_NAMES: Record<ElementalType, string> = {
  earth: 'Team Water + Earth',
  water: 'Team Water + Earth',
  fire: 'Team Fire + Air',
  air: 'Team Fire + Air',
  aeterna: '',
};

const TEAM_WIN_CONDITIONS: Record<ElementalType, string> = {
  earth: 'Capture <strong>Krakatoa</strong>',
  water: 'Capture <strong>Krakatoa</strong>',
  fire: 'Place all 11 Fire tokens or capture <strong>Kaijom</strong>',
  air: 'Place all 11 Fire tokens or capture <strong>Kaijom</strong>',
  aeterna: '',
};

const ELEMENTAL_NAMES: Record<ElementalType, string> = {
  earth: 'Kaijom',
  water: 'Nitsuji',
  fire: 'Krakatoa',
  aeterna: 'Aeterna',
  air: 'Aethora',
};

const ELEMENTAL_LABELS: Record<ElementalType, string> = {
  earth: 'Earth',
  water: 'Water',
  fire: 'Fire',
  aeterna: 'The Island',
  air: 'Air',
};

const WIN_CONDITIONS: Record<ElementalType, string> = {
  earth: 'Catch <strong>Nitsuji</strong> or 3 Forests on board',
  water: 'Catch <strong>Krakatoa</strong> or trap Fire',
  fire: 'Catch <strong>Kaijom</strong> or place all 11 Fire tokens',
  aeterna: 'Balance all powers or exhaust the deck',
  air: 'Place all 11 Fire tokens',
};

const AVATAR_IMAGES: Record<ElementalType, string> = {
  earth: 'assets/characters/elementals_illustration (earth).png',
  water: 'assets/characters/elementals_illustration (water).png',
  fire: 'assets/characters/elementals_illustration (fire).png',
  aeterna: 'assets/characters/elementals_illustration (aeterna).png',
  air: 'assets/characters/elementals_illustration (air).png',
};

const CARD_IMAGES: Record<ElementalType, string> = {
  earth: 'assets/kaijom.png',
  water: 'assets/nitsuji.png',
  fire: 'assets/krakatoa.png',
  aeterna: 'assets/aeterna.png',
  air: 'assets/aethora.png',
};

export class PlayerPanel {
  constructor(private container: HTMLElement) {}

  render(state: GameState) {
    const currentPlayer = state.currentPlayer;
    const specialCard = state.specialDeck.activeCard;
    const nextCard = state.specialDeck.nextCard;

    const playerCards = state.turnOrder.map(type => {
      const player = state.getPlayer(type);
      const isActive = type === currentPlayer;
      // In multiplayer, "Hunts You" is relative to localPlayer; in hotseat, relative to currentPlayer
      const myType = state.localPlayer ?? currentPlayer;
      const hunts = state.isTeams ? TEAM_HUNT_CHAIN[type] : HUNT_CHAIN[type];
      const isHunting = hunts !== null && hunts === myType;
      const teamTag = state.isTeams ? ` · ${TEAM_NAMES[type]}` : '';
      const winText = type === 'aeterna' ? this.getAeternaWinText(state)
        : state.isTeams ? TEAM_WIN_CONDITIONS[type]
        : WIN_CONDITIONS[type];

      return `
        <div class="player-card theme-${type}${isActive ? ' active-turn' : ''}">
          <div class="player-card-header">
            <div class="player-avatar">
              <img src="${AVATAR_IMAGES[type]}" alt="${ELEMENTAL_NAMES[type]}" style="width:100%;height:100%;object-fit:cover;">
            </div>
            <div class="player-info">
              <div class="player-elemental-name">${ELEMENTAL_NAMES[type]}</div>
              <div class="player-username">${ELEMENTAL_LABELS[type]}${teamTag}${isHunting ? ' <span class="player-hunt-badge"><span class="material-icons">gps_fixed</span> Hunts You</span>' : ''}</div>
            </div>
          </div>
          <div class="player-card-body">
            <div class="win-condition">
              <span class="material-icons">emoji_events</span>
              <span class="win-condition-text">${winText}</span>
            </div>
            <div class="token-supply">
              ${type === 'air' ? this.renderAirStatus(state) : this.renderSupply(player.supplies, type)}
            </div>
            ${type === 'aeterna' ? this.renderPowerTrack(state) : ''}
            <div class="action-markers">
              <button class="action-info-btn" data-player="${type}">
                <span class="material-icons">info_outline</span>
                Actions${player.actionMarker ? ` <span class="cooldown-badge">⏳ ${getActionsForElemental(type).find(a => a.id === player.actionMarker)?.name ?? player.actionMarker}</span>` : ''}
              </button>
            </div>
          </div>
        </div>
      `;
    }).join('');

    const specialCardHtml = `
      <div class="special-card-area">
        <div class="special-card-label">
          <span class="material-icons">auto_awesome</span>
          Active Special Ability
        </div>
        <div class="special-card-active">
          <div class="special-card-name">${specialCard?.name ?? 'No card'}</div>
          <div class="special-card-desc">${specialCard?.description ?? ''}</div>
        </div>
        ${nextCard ? `
          <div class="special-card-next">
            <span class="special-card-next-label">Next:</span>
            <span class="special-card-next-name">${nextCard.name}</span>
          </div>
        ` : ''}
      </div>
    `;

    const is4p = state.playerCount === 4;
    this.container.innerHTML = (is4p
      ? `<div class="player-cards-grid">${playerCards}</div>`
      : playerCards) + specialCardHtml;

    // Show full-page character card overlay
    this.container.querySelectorAll('.action-info-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const playerType = btn.getAttribute('data-player') as ElementalType;
        const existing = document.getElementById('char-card-overlay');
        if (existing) { existing.remove(); return; }

        const overlay = document.createElement('div');
        overlay.id = 'char-card-overlay';
        overlay.innerHTML = `
          <div class="char-card-backdrop"></div>
          <div class="char-card-content">
            <img src="${CARD_IMAGES[playerType]}" alt="${ELEMENTAL_NAMES[playerType]}">
            <button class="char-card-close"><span class="material-icons">close</span></button>
          </div>
        `;
        document.body.appendChild(overlay);

        const close = () => overlay.remove();
        overlay.querySelector('.char-card-backdrop')!.addEventListener('click', close);
        overlay.querySelector('.char-card-close')!.addEventListener('click', close);
      });
    });
  }

  private renderPowerTrack(state: GameState): string {
    const powers: { type: ElementalType; name: string; power: number; color: string }[] = [
      { type: 'earth', name: 'Earth', power: state.getElementalPower('earth'), color: 'var(--earth-primary)' },
      { type: 'water', name: 'Water', power: state.getElementalPower('water'), color: 'var(--water-primary)' },
      { type: 'fire', name: 'Fire', power: state.getElementalPower('fire'), color: 'var(--fire-primary)' },
    ];
    const allEqual = powers[0].power === powers[1].power && powers[1].power === powers[2].power;

    return `
      <div class="power-track">
        <div class="power-track-label">
          <span class="material-icons">balance</span>
          Elemental Power ${allEqual ? '<span class="power-balanced">⚖ Balanced!</span>' : ''}
        </div>
        ${powers.map(p => `
          <div class="power-track-row">
            <span class="power-track-name" style="color: ${p.color}">${p.name}</span>
            <div class="power-track-bar">
              ${[1, 2, 3, 4, 5].map(i => `<div class="power-pip${i <= p.power ? ' filled' : ''}" style="--pip-color: ${p.color}"></div>`).join('')}
            </div>
            <span class="power-track-value">${p.power}</span>
          </div>
        `).join('')}
      </div>
    `;
  }

  private renderAirStatus(state: GameState): string {
    const wind = WIND_DIRECTIONS[state.windDir];
    return `
      <div class="token-chip">${wind.arrow} Wind: ${wind.name}</div>
      <div class="token-chip">${state.airHexes.length} / 2 Meeples</div>
      ${state.tempestBarrier ? '<div class="token-chip"><span class="bonus-movement" style="color: var(--air-primary); margin-left: 0;">Tempest Barrier active</span></div>' : ''}
    `;
  }

  private renderSupply(supplies: Record<string, number>, type: ElementalType): string {
    const chips: string[] = [];
    for (const [token, count] of Object.entries(supplies)) {
      const max = this.getMaxSupply(token);
      const onBoard = max - count;
      const bonusTag = type === 'fire' && token === 'fire' && count <= 4
        ? ' <span class="bonus-movement">Bonus movement!</span>'
        : '';
      chips.push(`
        <div class="token-chip">
          <span class="token-dot ${token}"></span>
          ${onBoard} / ${max} ${token.charAt(0).toUpperCase() + token.slice(1)}${bonusTag}
        </div>
      `);
    }
    return chips.join('');
  }

  private getMaxSupply(token: string): number {
    switch (token) {
      case 'mountain': return 4;
      case 'forest': return 3;
      case 'fire': return 11;
      case 'lake': return 5;
      case 'fog': return 2;
      case 'ocean': return 2;
      default: return 0;
    }
  }

  private getAeternaWinText(state: GameState): string {
    const used = state.specialDeck.discard.length;
    const total = used + state.specialDeck.deck.length;
    return `Balance all powers or exhaust the deck (${used}/${total})`;
  }
}
