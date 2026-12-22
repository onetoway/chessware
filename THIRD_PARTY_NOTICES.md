# Сторонние материалы (Third-party notices)

Chessware (Build 12) распространяется под AGPL-3.0 (файл `LICENSE`). Ниже перечислено всё, что в приложение
взято из чужих источников. Те же сведения показываются в самом приложении: **Настройки → О приложении → Лицензии**.
Полные тексты лицензий лежат в папке `licenses/`; для приложения из них собирается `app/src/main/assets/web/licenses.js`
(`python3 tools/make_licenses.py`).

Авторские уведомления не изменялись. Файлы фигур скопированы из репозитория Lichess
(<https://github.com/lichess-org/lila>, каталог `public/piece/<набор>`, состояние на 2026-12-15, коммит 53953fc)
байт в байт, без правок.

## Движок и данные

| Что | Автор | Лицензия | Источник |
|---|---|---|---|
| Модель Maia 3 79M (движок) | CSSLab | AGPL-3.0 | <https://github.com/CSSLab/maia3> |
| ONNX-конвертация модели | bqrio (сторонняя) | AGPL-3.0 (как указано в README проекта) | <https://huggingface.co/bqrio/maia3-onnx> |
| Звуки (набор sfx) | Enigmahack, из Lichess | AGPL-3.0+ | <https://github.com/lichess-org/lila/tree/master/public/sound> |
| ONNX Runtime | Microsoft | MIT | <https://github.com/microsoft/onnxruntime> |

## Наборы фигур

| Набор в приложении | Автор | Лицензия | Источник | Обязательное указание авторства |
|---|---|---|---|---|
| Базовые | проект Chessware (набор из Build 11) | AGPL-3.0, как весь репозиторий | этот репозиторий, `app/src/main/assets/web/pieces/*.svg` | нет |
| Cburnett | Colin M. L. Burnett | GPL-2.0 или новее | Wikimedia Commons, набор в составе Lichess | сохранять уведомление автора и лицензию |
| Merida | Armando Hernandez Marroquin | GPL-2.0 или новее | Lichess `public/piece/merida` | то же |
| Mpchess | Maxime Chupin | GPL-3.0 или новее | <https://github.com/chupinmaxime/mpchess-pieces> | то же |
| Rhos | RhosGFX | CC0 1.0 | <https://rhosgfx.itch.io/vector-chess-pieces> | не требуется (автор просит ссылку на его страницу, это сделано здесь) |
| Chessnut | Alexis Luengas | Apache-2.0 | <https://github.com/LexLuengas/chessnut-pieces> | сохранять лицензию и уведомления |
| Celtic | Maurizio Monge | MIT | <https://github.com/maurimo/chess-art> | сохранять уведомление об авторском праве и текст MIT |
| Spatial | Maurizio Monge | MIT | <https://github.com/maurimo/chess-art> | то же |

Как проверены лицензии:

* Cburnett, Rhos, Mpchess: подтверждены не только файлом `COPYING.md` Lichess, но и независимыми источниками
  (страница автора на itch.io для Rhos; CTAN и репозиторий автора для Mpchess; описание в python-chess для Cburnett).
* Merida: подтверждена `COPYING.md` Lichess и косвенно сторонним проектом, который берёт её из того же набора.
* **Chessnut, Celtic, Spatial: лицензия подтверждена только записью в `COPYING.md` Lichess.** Первоисточники
  проверить не удалось (в тот момент были недоступны). Если нужна полная уверенность, эти три набора можно убрать
  удалением записи из `look.js` и папки из `pieces/`.

Не использованы: наборы с лицензиями NC (некоммерческие) и SA, «freeware» и без лицензии (alpha, chess7, companion,
leipzig, reillycraig, riohacha, shahi-ivory-brown, все CC BY-NC-SA и др.).

## Доски

Доски Chessware не используют чужих файлов: цвета и градиенты заданы в `look.js` и `style.css`. Растровые
доски Lichess не копировались.

## Условия копилефта

Наборы Cburnett, Merida, Mpchess распространяются по GPL. Приложение в целом и его исходный код выпускаются
под AGPL-3.0, исходный код доступен в репозитории проекта; GPL-2.0-or-later и GPL-3.0-or-later допускают такое
объединение с AGPL-3.0.
