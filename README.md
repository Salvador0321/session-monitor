# session-monitor

Claude Code（デスクトップアプリのCodeタブ／ターミナル）のチャットの横に、使用量とエージェントの状態を常に表示するmodです。

- このセッションのコンテキスト使用率と推定コスト
- プラン全体の5時間・1週間の上限（経過時間の位置とペース予測つき）
- エージェントごとの状態（作業中・待機中・完了・失敗）。デスクトップでは、Claudeとエージェントがドット絵のダックスになって、「作業中・承認待ち・休憩中・問題対応中」の部屋（1軒の家の中でドアでつながっています）を歩き回る様子で表示
- 各返答の下に、そのターンの費用と5時間上限の増加分
- 上限が80%・90%を超えたとき、コンテキストが85%を超えたときの通知

## インストール

ターミナルの Claude Code で:

```
/plugin install session-monitor --marketplace Salvador0321/session-monitor
```

または

```
claude plugin install session-monitor --marketplace Salvador0321/session-monitor
```

デスクトップアプリでは、入力欄の横の + → プラグイン → マーケットプレイスを追加 で `Salvador0321/session-monitor` を入れ、プラグインを追加します。

非公開リポジトリの場合、インストールするPCに github.com へのgit認証（SSHキー、または `gh auth login` のあと `gh auth setup-git`）が必要です。

ペインを閉じたときは `/session-monitor` で開き直せます。
