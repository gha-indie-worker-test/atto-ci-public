# Example search data

The search box on the Play page finds examples by meaning and by keyword. Everything runs in the page: queries are never sent anywhere, and these files load only when the box is first used.

| File | Contents | Edit by hand? |
| --- | --- | --- |
| `use-when.json` | One line per example saying what someone would use it for | Yes |
| `examples.json` | Name, purpose, comment text and three 64-byte vectors per example | No, generated |
| `words.bin` | Vectors for 9,024 common word pieces, from minishlab/potion-base-2M (MIT) | No, generated |

After adding an example, or changing a title, comment or purpose line, run this from the repository root and commit the result:

```sh
cargo run --release --manifest-path play/tools/example-search/Cargo.toml -- index play
```

`play/tests/example-search.test.mjs` fails if the data is out of date. A good purpose line improves results more than anything else here, so write one for every new example in the words a reader would type.
