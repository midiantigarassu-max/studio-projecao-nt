-- Banco D1 "recepcao-nt" (a API também cria sozinha se faltar)
create table if not exists config (chave text primary key, valor text not null);
create table if not exists sessoes (hash text primary key, aparelho text, versao text not null, criado integer not null, expira integer not null);
create table if not exists pendentes (id text primary key, lista text not null, tipo text not null, culto text not null, data text not null, nome_completo text, idade integer, classificacao text, telefone text, anonimo integer not null default 0, aparelho text, criado integer not null);
create index if not exists pendentes_lista on pendentes (lista);
create table if not exists comandos (id integer primary key autoincrement, tipo text not null, lista text, dados text not null, criado integer not null);
create table if not exists chat (id integer primary key autoincrement, origem text not null, aparelho text not null, autor text not null, texto text not null, criado integer not null, local_id integer unique, da_nuvem integer not null default 0, entregue_pc integer not null default 0);
create table if not exists presenca (aparelho text primary key, nome text, lista text, visto integer not null, desde integer not null);
create table if not exists tentativas (ip text not null, janela integer not null, n integer not null, primary key (ip, janela));
