export default function UserListCard({ title, users, emptyText }) {
  return (
    <section className="card">
      <div className="cardHeader">
        <h3>{title}</h3>
        <span>{users.length}</span>
      </div>
      {users.length === 0 ? (
        <p className="empty">{emptyText}</p>
      ) : (
        <ul className="userList">
          {users.map((username) => (
            <li key={username}>{username}</li>
          ))}
        </ul>
      )}
    </section>
  );
}
