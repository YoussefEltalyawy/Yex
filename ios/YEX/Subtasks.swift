import SwiftUI

/// A part of a task, such as a lecture's video, classwork or homework. Stored in task.subtasks as {id, title, done}.
struct Subtask: Identifiable, Equatable {
    var id = uuid7()
    var title: String
    var done = false

    static let lectureParts = ["Explanation video", "Classwork", "Homework"]

    static func list(_ values: [Value]) -> [Subtask] {
        values.compactMap { value in
            let row = value.object
            guard let title = row["title"]?.string else { return nil }
            let id = row.text("id")
            return Subtask(id: id.isEmpty ? uuid7() : id, title: title, done: row.flag("done"))
        }
    }
    static func values(_ items: [Subtask]) -> Value {
        .array(items.map { .object(["id": .text($0.id), "title": .text($0.title), "done": .bool($0.done)]) })
    }
    /// The same parts, unticked, for the next repeat.
    static func reset(_ values: [Value]) -> Value {
        Self.values(list(values).map { Subtask(id: $0.id, title: $0.title) })
    }
}

/// Form section: tick, rename, swipe to delete, and add.
struct SubtasksSection: View {
    @Environment(\.theme) private var theme
    @Binding var items: [Subtask]
    @Binding var draft: String
    /// How long a part usually takes, once that is known.
    var usual: (String) -> String? = { _ in nil }
    @FocusState private var adding: Bool
    /// The whole list reads from one side, the one most of its parts do, so the circles stay in a column.
    private var side: LayoutDirection {
        let named = items.filter { !$0.title.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty }
        return named.filter { isRTL($0.title) }.count * 2 > named.count ? .rightToLeft : .leftToRight
    }
    var body: some View {
        Section("Subtasks") {
            ForEach($items) { $item in
                HStack(spacing: 12) {
                    Button {
                        Feedback.play(.tick)
                        item.done.toggle()
                    } label: {
                        Image(systemName: item.done ? "checkmark.circle.fill" : "circle")
                            .font(.system(size: 20)).foregroundStyle(item.done ? theme.tint("mint") : theme.muted)
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(item.done ? "Mark not done" : "Mark done")
                    TextField("Subtask", text: $item.title)
                        .foregroundStyle(item.done ? theme.muted : theme.ink)
                    if !item.done, let time = usual(item.title) {
                        Text("usually \(time)").font(.caption).foregroundStyle(theme.muted).lineLimit(1).fixedSize()
                    }
                }
                .environment(\.layoutDirection, side)
            }
            .onDelete { items.remove(atOffsets: $0) }
            if items.isEmpty {
                Button(Subtask.lectureParts.joined(separator: ", ")) {
                    withAnimation { items = Subtask.lectureParts.map { Subtask(title: $0) } }
                }
            }
            TextField("Add a subtask", text: $draft)
                .focused($adding)
                .onSubmit {
                    let title = draft.trimmingCharacters(in: .whitespacesAndNewlines)
                    guard !title.isEmpty else { return }
                    withAnimation { items.append(Subtask(title: title)) }
                    draft = ""
                    adding = true
                }
                .textDirection(draft)
        }
    }
}
