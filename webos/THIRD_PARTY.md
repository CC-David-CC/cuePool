# CuePool WebOS build

CuePool is distributed under MIT or Apache-2.0. This port uses the native
`cuepool-core` show-file loader and format migrations.

The adapter's Cargo workspace uses four unmodified model modules from the
[MIT-licensed rustjay-lighting 0.1.0 package](https://crates.io/crates/rustjay-lighting/0.1.0).
The published crate checksum is
`a3dd7e63b7587e0a7457607a8ad40c2f74ce4d879cb6694a2a9dcddcb68d8b55`.
The release identifies
[BlueJayLouche's rustjay-engine commit c90dd2d](https://github.com/BlueJayLouche/rustjay-engine/tree/c90dd2dbcd4ab380787f60eb4ed186be11789b8b/crates/rustjay-lighting)
as its source. The portable manifest and entry point expose the fixture
models and omit the native transport and socket modules. The native CuePool
workspace continues to resolve the registry package.

## MIT license for the bundled rustjay-lighting model source

Copyright (c) BlueJayLouche and rustjay-engine contributors.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
