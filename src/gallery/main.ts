import '@fontsource/baloo-2/latin-800.css';
import '@fontsource/chango/latin-400.css';
import '@fontsource/archivo/latin-400.css';
import '@fontsource/archivo/latin-600.css';
import '../web/style.css';
import './style.css';
import { createBoard } from '../web/board.ts';
import { definitions } from '../web/cards.ts';
import { boardBounds, boards, page } from './page.ts';

document.body.insertAdjacentHTML('afterbegin', definitions);
document.querySelector('#gallery')!.innerHTML = page();
for (const field of document.querySelectorAll<HTMLElement>('[data-board]')) {
  const board = createBoard(() => {});
  field.prepend(board.svg);
  board.draw(boards[field.dataset.board!]!.content, boardBounds);
  board.recenter(false);
}
