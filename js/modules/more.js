/** מסך "עוד" בנייד — כל פריטי התפריט. */
import { h } from '../ui/dom.js';
import { pageHeader, setContent } from '../ui/components.js';
import { NAV, navItem } from '../ui/layout.js';

export function renderMore({ view }) {
  setContent(view, pageHeader('תפריט'), h('nav', { class: 'card more-nav' }, NAV.map((n) => navItem(n))));
}
