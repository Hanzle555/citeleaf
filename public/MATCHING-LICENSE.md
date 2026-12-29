# 开源代码许可

[refaudit 0.4.9](https://github.com/uw-share-lab/refaudit) 的部分 Python 代码已移植到 `matching.ts`。以下文件来自滑铁卢大学 SHARE Lab。

- [bibtex.py](https://github.com/uw-share-lab/refaudit/blob/main/src/refaudit/bibtex.py) (Git blob `bdba1afcfa9b5b71ebfae767886913356bae2c35`)
- [normalize.py](https://github.com/uw-share-lab/refaudit/blob/main/src/refaudit/normalize.py) (Git blob `0fc732a02423829302fb38498b11b4e7c9c4b957`)
- [checker.py](https://github.com/uw-share-lab/refaudit/blob/main/src/refaudit/checker.py) (Git blob `4643ffc3adb2dc24c0ebcb8a4604f34aafa9095e`)

本项目移植了 BibTeX 嵌套字段读取、文本与标识符规范化、首位作者姓氏比对及按标识符优先判断冲突的逻辑。改动包括中文引文与非拉丁文字支持、字符二元组相似度、跨库候选排序、多种标识符及分项比对。此移植版未调用原 Python 软件包，评分和结论可能与原版不同。

```
MIT License

Copyright (c) 2026 SHARE Lab, University of Waterloo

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
```

