// Notable deceased people in this tree, ordered chronologically.
import {everyone} from '../data.js';
import {h, icon} from './dom.js';
import {portrait} from './person.js';
import {pretty, yearsLabel, toBoth, cap, hasNotable, notableLinks} from './facts.js';

const TONES = [[1600, '255,140,66'], [1780, '255,176,92'], [1875, '255,214,150'], [1940, '226,240,216'], [9999, '176,232,214']];
const excerpt = (s, max = 200) => {
  s = String(s || '').replace(/\s+/g, ' ').trim();
  if (s.length <= max) return s;
  const cut = s.slice(0, max);
  const at = cut.lastIndexOf(' ');
  return (at > max * 0.6 ? cut.slice(0, at) : cut).trimEnd() + '…';
};

export function buildNotable({go}) {
  return box => {
    const people = everyone().filter(hasNotable).sort((a, b) => (a.year || 0) - (b.year || 0) || pretty(a.name).localeCompare(pretty(b.name)));
    const countText = people.length === 1 ? 'One notable relative in this tree.' : people.length.toLocaleString('en-US') + ' notable relatives, oldest first.';
    const items = people.map(p => {
      const img = portrait(p.id);
      const kin = toBoth(p.id).map(cap).join(' · ');
      const sum = excerpt(p.notable?.summary);
      const links = notableLinks(p.notable);
      const tone = (TONES.find(t => p.year <= t[0]) || TONES.at(-1))[1];
      return h('li', {class: 'ui-notable-item'},
        h('button', {type: 'button', class: 'ui-notable-go', onclick: () => go(p.id)},
          img
            ? h('img', {class: 'ui-notable-img', src: img, alt: '', loading: 'lazy'})
            : h('span', {class: 'ui-notable-spark', 'aria-hidden': 'true', style: '--tone:' + tone}),
          h('span', {class: 'ui-notable-body'},
            h('span', {class: 'ui-notable-head'},
              h('bdi', {class: 'ui-notable-name'}, pretty(p.name)),
              h('span', {class: 'ui-nstar', 'aria-hidden': 'true', title: 'Notable person'}, icon('star'))),
            h('span', {class: 'ui-notable-meta'}, [yearsLabel(p), kin].filter(Boolean).join(' · ')),
            sum && h('span', {class: 'ui-notable-sum'}, sum))),
        links.length ? h('div', {class: 'ui-notable-links'},
          links.map(lk => h('a', {href: lk.url, target: '_blank', rel: 'noopener noreferrer', class: 'ui-notable-ext'}, lk.label, ' \u2197'))) : '');
    });
    box.append(
      h('h2', {class: 'ui-h'}, 'Notable'),
      h('p', {class: 'ui-mute', style: 'margin-top:10px'}, countText),
      people.length ? h('ul', {class: 'ui-notable-list'}, items) : h('p', {class: 'ui-story'}, 'No notable people are marked in this tree yet.')
    );
  };
}
