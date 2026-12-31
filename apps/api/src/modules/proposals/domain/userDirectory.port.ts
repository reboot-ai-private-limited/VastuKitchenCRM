export interface DirectoryUser {
  id: string;
  name: string;
  phone?: string;
}

export interface UserDirectoryPort {
  find(ids: string[]): Promise<DirectoryUser[]>;
}
